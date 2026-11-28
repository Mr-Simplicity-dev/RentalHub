import React, { useEffect, useState } from 'react';
import api from '../../services/api';

const getFilename = (photo) =>
  String(photo || '').replace(/\\/g, '/').split('/').pop() || '';

const AuthenticatedPhotoPreview = ({ photo, title = 'Passport photo', onClose }) => {
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState('loading');
  const [url, setUrl] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const filename = getFilename(photo);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setStatus('loading');
    setUrl('');
    setErrorMessage('');

    if (!/^passport_\d+_[A-Za-z0-9_.-]+$/.test(filename)) {
      setStatus('missing');
      setErrorMessage('This saved photo is unavailable.');
      return () => {};
    }

    api.get(`/users/passport-photo/${encodeURIComponent(filename)}`, {
      responseType: 'blob',
    }).then((response) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(response.data);
      setUrl(objectUrl);
      setStatus('loaded');
    }).catch((error) => {
      if (!active) return;
      if (error.response?.status === 401) {
        setStatus('expired');
        setErrorMessage('Your session may have expired. Sign in again, then retry.');
      } else if (error.response?.status === 404) {
        setStatus('missing');
        setErrorMessage('The saved photo file is missing.');
      } else {
        setStatus('error');
        setErrorMessage(error.response?.data?.message || 'Could not load this private photo. Retry when you are online.');
      }
    });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [filename, retry]);

  if (!photo) return null;

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-3xl overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close photo preview" className="rounded px-3 py-1 text-slate-700 hover:bg-slate-100">
            Close
          </button>
        </div>
        <div className="flex min-h-64 items-center justify-center bg-slate-100 p-4">
          {status === 'loading' ? (
            <p role="status" className="text-sm text-slate-600">Loading private photo...</p>
          ) : null}
          {status === 'loaded' && url ? (
            <img src={url} alt={title} className="max-h-[75vh] max-w-full object-contain" onError={() => {
              setStatus('missing');
              setErrorMessage('The saved photo file could not be displayed.');
            }} />
          ) : null}
          {['missing', 'expired', 'error'].includes(status) ? (
            <div className="max-w-md text-center">
              <p role="alert" className="text-sm text-red-700">{errorMessage}</p>
              <button type="button" onClick={() => setRetry((current) => current + 1)} className="mt-3 rounded bg-blue-900 px-4 py-2 text-sm font-semibold text-white">
                Retry
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default AuthenticatedPhotoPreview;
