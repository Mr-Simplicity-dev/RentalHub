import { createMfaVerification } from './mfaVerification.cjs';
import axios from 'axios';
import { clearAuthSession, getAuthToken, setAuthToken, getCsrfToken, authGeneration } from './authStorage';
import { initializeWebSession, getWebSessionId, webSessionHeaders, adoptWebSession } from './webSessionClient';
import { requestMfaCode, resetMfaAttempts, showMfaEnrollment } from './mfaPromptService';

const API_BASE_URL = process.env.REACT_APP_API_URL || '/api';
const MUTATING_METHODS = new Set(['post', 'put', 'patch', 'delete']);

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

const browserDeviceId = () => {
  try {
    const key = 'rentalhub.browser-device';
    const saved = window.localStorage.getItem(key);
    if (saved && /^[a-f0-9-]{36}$/.test(saved)) return saved;
    const id = window.crypto.randomUUID();
    window.localStorage.setItem(key, id);
    return id;
  } catch { return null; }
};

// Track if a refresh is already in-flight to avoid multiple simultaneous calls
let isRefreshing = false;
let pendingRequests = [];
const invalidateSession = () => {
  clearAuthSession();
  delete api.defaults.headers.common.Authorization;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('rentalhub:session-expired'));
};

// Request interceptor to add auth token
const mfaVerification = createMfaVerification({
  requestCode: requestMfaCode,
  verify: code => api.post('/auth/2fa/verify', { code }),
});

api.interceptors.request.use(
  async (config) => {
    const generation=config.authGeneration ?? authGeneration();
    config.webSessionId=config.explicitSession ? (config.headers.get?.('X-RentalHub-Session-Id') || config.headers['X-RentalHub-Session-Id']) : await initializeWebSession();
    if(!config.explicitSession && generation!==authGeneration())throw Error('Sign-in changed while the request was running.');
    config.authGeneration=generation;
    config.headers['X-RentalHub-Session-Id']=config.webSessionId;
    const deviceId = browserDeviceId();
    if (deviceId) config.headers['X-RentalHub-Device-Id'] = deviceId;
    config.mfaGeneration = mfaVerification.generation();
    const token = getAuthToken();
    if (config.explicitSession) { return config; }
    if (config.skipAuth && typeof config.headers?.delete === 'function') {
      config.headers.delete('Authorization');
    } else if (config.skipAuth && config.headers) {
      delete config.headers.Authorization;
      delete config.headers.authorization;
    } else if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    const method = String(config.method || 'get').toLowerCase();
    const csrfToken = getCsrfToken();
    if (csrfToken && MUTATING_METHODS.has(method)) {
      config.headers['X-CSRF-Token'] = csrfToken;
    }

    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      if (typeof config.headers?.delete === 'function') {
        config.headers.delete('Content-Type');
        config.headers.delete('content-type');
      } else if (config.headers) {
        delete config.headers['Content-Type'];
        delete config.headers['content-type'];
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor with silent token refresh
api.interceptors.response.use(
  async (response) => {
    if(response.config?.authGeneration!==authGeneration() || response.config?.webSessionId!==getWebSessionId())throw Error('Sign-in changed while the request was running.');
    if(response.data?.data?.web_session_id){
      if(response.config.authGeneration!==authGeneration())throw Error('Sign-in changed while the request was running.');
      await adoptWebSession(response.data.data);
      if(response.config.authGeneration!==authGeneration())throw Error('Sign-in changed while the request was running.');
    }
    if (response.config?.mfaAttempts) resetMfaAttempts();
    return response;
  },
  async (error) => {
    const originalRequest = error.config;
    if(originalRequest && (originalRequest.authGeneration!==authGeneration() || originalRequest.webSessionId!==getWebSessionId()))return Promise.reject(error);

    if (['MFA_ENROLLMENT_REQUIRED', 'TOTP_NOT_ENABLED', 'TOTP_NOT_SETUP'].includes(error.response?.data?.code)) {
      showMfaEnrollment(error.response.data.message);
      return Promise.reject(error);
    }

    // Privileged dashboards answer 403 MFA_REQUIRED until a fresh TOTP code is
    // supplied. Ask for one, then replay the request with it attached.
    if (
      error.response?.status === 403 &&
      error.response?.data?.code === 'MFA_REQUIRED' &&
      originalRequest
    ) {
      const attempts = (originalRequest.mfaAttempts || 0) + 1;

      if (attempts > 3) {
        return Promise.reject(error);
      }

      try {
        await mfaVerification.ensure(originalRequest.mfaGeneration || 0, error.response?.data?.message || '');
        originalRequest.mfaAttempts = attempts;
        return api(originalRequest);
      } catch (promptError) {
        return Promise.reject(promptError);
      }
    }

    if (originalRequest?.skipAuthRefresh) {
      return Promise.reject(error);
    }

    // Only attempt refresh on 401 and if we haven't already retried
    if (error.response?.status !== 401 || originalRequest?._retry) {
      return Promise.reject(error);
    }

    // Don't try to refresh if the failing request was itself the refresh endpoint
    if (originalRequest?.url?.includes('/auth/refresh-token')) {
      invalidateSession();
      return Promise.reject(error);
    }

    if (isRefreshing) {
      // Queue this request until the refresh completes
      originalRequest._retry = true;
      return new Promise((resolve, reject) => {
        pendingRequests.push({ resolve, reject, request: originalRequest });
      });
    }

    originalRequest._retry = true;
    isRefreshing = true;
    const refreshGeneration=authGeneration();
    const refreshSessionId=getWebSessionId();

    try {
      const { data } = await axios.post(
        `${API_BASE_URL}/auth/refresh-token`,
        {},
        {
          withCredentials: true,
          headers: await webSessionHeaders(),
        }
      );

      if (!data?.success || !data?.data?.token) {
        throw new Error(
          data?.message || 'Authentication token refresh failed'
        );
      }

      if(refreshGeneration!==authGeneration()||refreshSessionId!==getWebSessionId())throw Error('Sign-in changed while refreshing.');
      if(!(await adoptWebSession(data.data)))throw Error('Incomplete session refresh response.');
      if(refreshGeneration!==authGeneration()||refreshSessionId!==getWebSessionId())throw Error('Sign-in changed while refreshing.');
      const newToken = data.data.token;

      setAuthToken(newToken);

      api.defaults.headers.common.Authorization =
        `Bearer ${newToken}`;

      // Release the refresh lock before replaying queued requests.
      isRefreshing = false;

      const queuedRequests = [...pendingRequests];
      pendingRequests = [];

      queuedRequests.forEach(({ resolve, request }) => {
        request.headers = request.headers || {};
        request.headers.Authorization = `Bearer ${newToken}`;
        resolve(api(request));
      });

      // Retry the original request with the refreshed token.
      originalRequest.headers =
        originalRequest.headers || {};

      originalRequest.headers.Authorization =
        `Bearer ${newToken}`;

      return api(originalRequest);
    } catch (refreshError) {
      // Release the refresh lock and clear the failed session.
      isRefreshing = false;
      const queuedRequests = pendingRequests;
      pendingRequests = [];
      queuedRequests.forEach(({ reject }) => reject(refreshError));
      // A temporary outage must not destroy a valid browser session.
      if (refreshError.response?.status === 401 && refreshGeneration===authGeneration() && refreshSessionId===getWebSessionId()) invalidateSession();

      return Promise.reject(refreshError);
    }
  }
);

export default api;
