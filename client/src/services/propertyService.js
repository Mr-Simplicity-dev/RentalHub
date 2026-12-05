import api from './api';

export const propertyService = {
  // Get all states
  getStates: async () => {
    const response = await api.get('/properties/states');
    return response.data;
  },

  getLocationOptions: async () => {
    const response = await api.get('/property-utils/location-options');
    return response.data;
  },

  // Browse properties
  browseProperties: async (page = 1, limit = 20) => {
    const response = await api.get('/properties/browse', {
      params: { page, limit }
    });
    return response.data;
  },

  // Search properties
  searchProperties: async (filters) => {
    const response = await api.get('/properties/search', { params: filters });
    return response.data;
  },

  // Get featured properties
  getFeaturedProperties: async (limit = 10) => {
    const response = await api.get('/properties/featured', { params: { limit } });
    return response.data;
  },

  // Get property by ID
  getPropertyById: async (id) => {
    const response = await api.get(`/properties/${id}`);
    return response.data;
  },

  // Get full property details (requires property unlock payment)
  getFullPropertyDetails: async (id) => {
    const response = await api.get(`/properties/${id}/details`);
    return response.data;
  },

  translateDescription: async (id, targetLanguage) => {
    const response = await api.post(`/properties/${id}/translate-description`, {
      target_language: targetLanguage,
    });
    return response.data;
  },

  // Create property
  createProperty: async (propertyData) => {
    const response = await api.post('/properties', propertyData);
    return response.data;
  },

  createLiveCaptureSession: async () => {
    const response = await api.post('/properties/live-capture/session');
    return response.data;
  },

  stagePhoto: async (photo, token) => {
    const data = new FormData();
    data.append('capture_token', token);
    data.append('photos', photo);
    return (await api.post('/properties/live-capture/photo', data)).data;
  },

  getSubmission: async (key) => (await api.get(`/properties/submissions/${encodeURIComponent(key)}`)).data,

  // Update property
  updateProperty: async (id, propertyData) => {
    const response = await api.put(`/properties/${id}`, propertyData);
    return response.data;
  },

  // Delete property
  deleteProperty: async (id) => {
    const response = await api.delete(`/properties/${id}`);
    return response.data;
  },

  // Upload property photos
  uploadPhotos: async (propertyId, files, captureTokens = []) => {
    const formData = new FormData();
    formData.append('image_capture_source', 'live_camera');
    formData.append('image_capture_tokens', JSON.stringify(captureTokens));
    files.forEach(file => {
      formData.append('photos', file);
    });
    const response = await api.post(`/properties/${propertyId}/photos`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return response.data;
  },

  // Upload short live-camera clips that are slow-motioned into the tour video
  uploadClips: async (propertyId, files, captureTokens = [], shotKeys = []) => {
    if (files.length > 1) {
      const results = [];
      for (let i = 0; i < files.length; i++) {
        const result = await propertyService.uploadClips(propertyId, [files[i]], [captureTokens[i]], shotKeys.length ? [shotKeys[i]] : []);
        if (!result.success) return result;
        results.push(...(Array.isArray(result.data) ? result.data : []));
      }
      return { success: true, data: results };
    }
    const formData = new FormData();
    formData.append('image_capture_source', 'live_camera');
    formData.append('image_capture_tokens', JSON.stringify(captureTokens));
    formData.append('clip_shot_keys', JSON.stringify(shotKeys));
    files.forEach(file => {
      formData.append('clips', file);
    });
    const response = await api.post(`/properties/${propertyId}/clips`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return response.data;
  },

  // Delete property photo
  deletePhoto: async (propertyId, photoId) => {
    const response = await api.delete(`/properties/${propertyId}/photos/${photoId}`);
    return response.data;
  },

  analyzeDamagePhoto: async (formData) => {
    const response = await api.post('/properties/damage-analysis', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return response.data;
  },

  saveDamageReport: async (propertyId, formData) => {
    const response = await api.post(`/properties/${propertyId}/damage-report`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return response.data;
  },

  // Get my properties (landlord)
  getMyProperties: async (params) => {
    const response = await api.get('/properties/landlord/my-properties', { params });
    return response.data;
  },

  // Toggle availability
  toggleAvailability: async (id, isAvailable) => {
    const response = await api.patch(`/properties/${id}/availability`, typeof isAvailable==='boolean'?{is_available:isAvailable}:{});
    return response.data;
  },

  unlistProperty: async (id) => (await api.patch(`/properties/${id}/unlist`)).data,

  // Save property
  saveProperty: async (id) => {
    const response = await api.post(`/properties/${id}/save`);
    return response.data;
  },

  // Unsave property
  unsaveProperty: async (id) => {
    const response = await api.delete(`/properties/${id}/save`);
    return response.data;
  },

  // Get saved properties
  getSavedProperties: async (params) => {
    const response = await api.get('/properties/user/saved', { params });
    return response.data;
  },

  // Add review
  addReview: async (propertyId, reviewData) => {
    const response = await api.post(`/properties/${propertyId}/review`, reviewData);
    return response.data;
  },

  // Get property reviews
  getPropertyReviews: async (propertyId, params) => {
    const response = await api.get(`/properties/${propertyId}/reviews`, { params });
    return response.data;
  },

  // Get property stats
  getPropertyStats: async (propertyId) => {
    const response = await api.get(`/properties/${propertyId}/stats`);
    return response.data;
  },

  // Get popular locations
  getPopularLocations: async (limit = 10) => {
    const response = await api.get('/property-utils/popular-locations', { params: { limit } });
    return response.data;
  },

  // Get similar properties
  getSimilarProperties: async (propertyId, limit = 5) => {
    const response = await api.get(`/property-utils/similar/${propertyId}`, { params: { limit } });
    return response.data;
  },

  // Get recommendations
  getRecommendations: async (limit = 10) => {
    const response = await api.get('/property-utils/recommendations', { params: { limit } });
    return response.data;
  },

  // Submit tenant request when desired property type is unavailable
  getPropertyAlertConfig: async (params = {}) => {
    const response = await api.get('/property-alerts/config', { params });
    return response.data;
  },

  requestPropertyAlert: async (requestData) => {
    const response = await api.post('/property-alerts/request', requestData);
    return response.data;
  },

  completePropertyAlertRequest: async (reference) => {
    const response = await api.post(`/property-alerts/request/complete/${reference}`);
    return response.data;
  },
};
