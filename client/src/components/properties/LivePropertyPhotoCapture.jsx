import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FaCamera, FaImages, FaRedo, FaTimes, FaTrash } from 'react-icons/fa';
import { toast } from 'react-toastify';
import { propertyService } from '../../services/propertyService';
import { useTranslation } from 'react-i18next';

const DEFAULT_MAX_PHOTOS = 8;
const EMPTY_MEDIA = Object.freeze([]);

/**
 * The guided shot list. It is the running order for the whole photo set, and
 * the server builds the automatic tour video in this same order, so the video
 * walks in from the street and moves through the house instead of jumping
 * around. Keep this list in step with GUIDED_SHOTS on the server.
 */
export const GUIDED_SHOT_PROMPTS = [
  { key: 'building_front', label: 'Front of the building', hint: 'Stand outside and face the main entrance.' },
  { key: 'compound', label: 'Compound / surroundings', hint: 'Show the yard, gate and parking space.' },
  { key: 'sitting_room', label: 'Sitting room', hint: 'Stand at the doorway and show the whole room.' },
  { key: 'kitchen', label: 'Kitchen', hint: 'Capture the counters and fittings.' },
  { key: 'bedroom', label: 'Bedroom', hint: 'Show the room and any wardrobe.' },
  { key: 'bathroom', label: 'Bathroom', hint: 'Show the fittings and water source.' },
  { key: 'toilet', label: 'Toilet', hint: 'Show the toilet and its condition.' },
  { key: 'street', label: 'Street outside', hint: 'Show the road and how the house is reached.' },
];

const getCameraErrorMessage = (error, t) => {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
    return t('live_property_capture.camera_permission_denied', 'Camera permission was denied. Allow camera access and try again.');
  }

  if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') {
    return t('live_property_capture.no_camera_found', 'No camera was found on this device.');
  }

  if (error?.name === 'NotReadableError' || error?.name === 'TrackStartError') {
    return t('live_property_capture.camera_in_use', 'Camera is already in use by another app.');
  }

  return t('live_property_capture.unable_to_open_camera', 'Unable to open camera. Use HTTPS or localhost and try again.');
};

const buildCameraConstraints = (facingMode) => ({
  audio: false,
  video: {
    facingMode: { ideal: facingMode },
    width: { ideal: 1920 },
    height: { ideal: 1080 },
  },
});

const LivePropertyPhotoCapture = ({
  photos = EMPTY_MEDIA,
  captureTokens = EMPTY_MEDIA,
  onChange,
  onTokensChange,
  maxPhotos = DEFAULT_MAX_PHOTOS,
  disabled = false,
  claimCamera,
}) => {
  const { t } = useTranslation();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const cameraGeneration = useRef(0);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [captureLoading, setCaptureLoading] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [facingMode, setFacingMode] = useState('environment');
  const [previews, setPreviews] = useState([]);
  const [pendingPhoto, setPendingPhoto] = useState(null);

  useEffect(() => {
    const nextPreviews = photos.map((file, index) => ({
        key: `${file.name || 'property'}-${file.size || 0}-${file.lastModified || index}-${index}`,
        name: file.name || `property-photo-${index + 1}.jpg`,
        url: URL.createObjectURL(file),
    }));

    setPreviews(nextPreviews);

    return () => {
      nextPreviews.forEach((preview) => URL.revokeObjectURL(preview.url));
    };
  }, [photos]);

  const attachStream = useCallback(async (stream) => {
    streamRef.current = stream;
    setCameraOpen(true);
  }, []);

  useEffect(() => {
    if (!cameraOpen || !videoRef.current || !streamRef.current) return;
    const video = videoRef.current;
    video.srcObject = streamRef.current;
    video.play().catch(() => setCameraError('Camera preview could not start. Close and reopen the camera.'));
  }, [cameraOpen]);
  useEffect(() => {
    if (!cameraOpen || previewReady) return undefined;
    const timer = setTimeout(() => setCameraError('Camera preview could not start. Close and reopen the camera.'), 10000);
    return () => clearTimeout(timer);
  }, [cameraOpen, previewReady]);

  const stopCamera = useCallback(() => {
    cameraGeneration.current++;
    setPreviewReady(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraOpen(false);
    setCameraLoading(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const startCamera = useCallback(
    async (mode = facingMode) => {
      if (disabled) return;

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(t('live_property_capture.camera_not_supported', 'Camera is not supported on this browser.'));
        return;
      }

      setCameraError('');
      stopCamera();
      if (claimCamera?.(stopCamera) === false) { setCameraError('Finish the current clip recording before opening the photo camera.'); return; }
      const generation = cameraGeneration.current;
      setCameraLoading(true);

      try {
        let stream;

        try {
          stream = await navigator.mediaDevices.getUserMedia(buildCameraConstraints(mode));
        } catch (error) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
        }

        if (generation !== cameraGeneration.current) { stream.getTracks().forEach(track => track.stop()); return; }
        setFacingMode(mode);
        await attachStream(stream);
      } catch (error) {
        console.error('Property camera failed:', error);
        if (generation === cameraGeneration.current) setCameraError(getCameraErrorMessage(error, t));
      } finally {
        if (generation === cameraGeneration.current) setCameraLoading(false);
      }
    },
    [attachStream, disabled, facingMode, stopCamera, claimCamera, t]
  );

  const switchCamera = useCallback(() => {
    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    startCamera(nextMode);
  }, [facingMode, startCamera]);

  const verifyPendingPhoto = useCallback(async (file) => {
    setCaptureLoading(true);
    setCameraError('');
    try {
      const session = await propertyService.createLiveCaptureSession();
      const token = session?.data?.token;
      if (!session?.success || !token) {
        setPendingPhoto(file);
        setCameraError(t('live_property_capture.verify_failed_retake', 'Could not verify the live photo. The captured image is preserved; retry verification.'));
        return;
      }

      const nextPhotos = [...photos, file];
      file.captureExpiresAt = Date.now() + Number(session.data.expires_in_seconds || 600) * 1000;
      const nextTokens = [...captureTokens, token];
      onChange?.(nextPhotos, nextTokens);
      onTokensChange?.(nextTokens);
      setPendingPhoto(null);
      if (nextPhotos.length >= maxPhotos) stopCamera();
    } catch (error) {
      setPendingPhoto(file);
      setCameraError(error?.response?.data?.message || t('live_property_capture.verify_failed_try_again', 'Could not verify the live photo. The captured image is preserved; retry verification.'));
    } finally {
      setCaptureLoading(false);
    }
  }, [captureTokens, onChange, onTokensChange, photos, t, maxPhotos, stopCamera]);

  const capturePhoto = useCallback(() => {
    const video = videoRef.current;

    if (!video || video.readyState < 2) {
      toast.error(t('live_property_capture.camera_not_ready', 'Camera is not ready yet.'));
      return;
    }

    if (photos.length >= maxPhotos) {
      toast.error(t('live_property_capture.max_photos_reached', 'You can capture up to {{maxPhotos}} property photos.', { maxPhotos }));
      return;
    }

    if (captureLoading || pendingPhoto) {
      return;
    }

    const sourceWidth = video.videoWidth || 1280;
    const sourceHeight = video.videoHeight || 720;
    const scale = Math.min(1, 1600 / Math.max(sourceWidth, sourceHeight));
    const width = Math.round(sourceWidth * scale);
    const height = Math.round(sourceHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext('2d');
    context.drawImage(video, 0, 0, width, height);

    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          toast.error(t('live_property_capture.capture_failed', 'Could not capture photo. Please try again.'));
          return;
        }

        const file = new File(
          [blob],
          `property-live-${Date.now()}-${photos.length + 1}.jpg`,
          { type: 'image/jpeg' }
        );
        setPendingPhoto(file);
        await verifyPendingPhoto(file);
      },
      'image/jpeg',
      0.8
    );
  }, [captureLoading, maxPhotos, pendingPhoto, photos, t, verifyPendingPhoto]);

  const removePhoto = useCallback(
    (index) => {
      const nextPhotos = photos.filter((_, photoIndex) => photoIndex !== index);
      const nextTokens = captureTokens.filter((_, tokenIndex) => tokenIndex !== index);

      onChange?.(nextPhotos, nextTokens);
      onTokensChange?.(nextTokens);
    },
    [captureTokens, onChange, onTokensChange, photos]
  );

  const clearPhotos = useCallback(() => {
    onChange?.([], []);
    onTokensChange?.([]);
    setPendingPhoto(null);
    setCameraError('');
  }, [onChange, onTokensChange]);

  const canCaptureMore = photos.length < maxPhotos;
  const currentShot = GUIDED_SHOT_PROMPTS[Math.min(photos.length, GUIDED_SHOT_PROMPTS.length - 1)];

  return (
    <section className="space-y-4 rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <label className="block text-sm font-semibold text-gray-900">{t('live_property_capture.property_images', 'Property Images')}</label>
          <p className="mt-1 text-xs text-gray-500">{t('live_property_capture.live_photos_captured', '{{count}}/{{max}} live photos captured', { count: photos.length, max: maxPhotos })}</p>
        </div>

        <button
          type="button"
          onClick={() => startCamera('environment')}
          disabled={disabled || cameraLoading || !canCaptureMore}
          className="btn btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <FaCamera className="text-sm" />
          {cameraLoading || (cameraOpen && !previewReady && !cameraError) ? t('live_property_capture.opening_camera', 'Opening camera...') : cameraOpen && previewReady ? t('live_property_capture.camera_ready', 'Camera ready') : cameraOpen ? 'Retry camera' : t('live_property_capture.open_camera', 'Open camera')}
        </button>
      </div>

      {cameraError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {cameraError}
          {pendingPhoto ? (
            <button
              type="button"
              onClick={() => verifyPendingPhoto(pendingPhoto)}
              disabled={captureLoading}
              className="ml-3 font-semibold underline disabled:opacity-50"
            >
              {captureLoading ? t('live_property_capture.saving', 'Saving...') : t('live_property_capture.retry_verification', 'Retry verification')}
            </button>
          ) : null}
        </div>
      )}

      {canCaptureMore && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
            {t('live_property_capture.next_shot', 'Shot {{number}} of {{max}}', {
              number: photos.length + 1,
              max: Math.min(maxPhotos, GUIDED_SHOT_PROMPTS.length),
            })}
          </p>
          <p className="mt-1 text-sm font-semibold text-sky-900">{currentShot.label}</p>
          <p className="mt-0.5 text-xs text-sky-700">{currentShot.hint}</p>
        </div>
      )}

      {cameraOpen && (
        <div className="space-y-3">
          <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-black">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              onCanPlay={() => { setPreviewReady(true); setCameraError(''); }}
              className="h-full w-full object-cover"
            />
            <div className="pointer-events-none absolute inset-0 border-[10px] border-black/10" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pb-3 pt-8">
              <p className="text-sm font-semibold text-white">{currentShot.label}</p>
              <p className="text-xs text-white/80">{currentShot.hint}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={switchCamera}
              className="btn btn-secondary inline-flex items-center justify-center gap-2 text-sm"
            >
              <FaRedo className="text-xs" />
              {t('live_property_capture.switch', 'Switch')}
            </button>
            <button
              type="button"
              onClick={capturePhoto}
              disabled={!previewReady || !canCaptureMore || captureLoading || Boolean(pendingPhoto)}
              className="btn btn-primary inline-flex items-center justify-center gap-2 text-sm disabled:opacity-50"
            >
              <FaCamera className="text-xs" />
              {captureLoading ? t('live_property_capture.saving', 'Saving...') : t('live_property_capture.capture', 'Capture')}
            </button>
            <button
              type="button"
              onClick={stopCamera}
              className="btn inline-flex items-center justify-center gap-2 text-sm"
            >
              <FaTimes className="text-xs" />
              {t('live_property_capture.close', 'Close')}
            </button>
          </div>
        </div>
      )}

      {previews.length > 0 ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {previews.map((preview, index) => (
              <div key={preview.key} className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-gray-200 bg-gray-100">
                <img
                  src={preview.url}
                  alt={t('live_property_capture.captured_property_alt', 'Captured property {{number}}', { number: index + 1 })}
                  className="h-full w-full object-cover"
                />
                {GUIDED_SHOT_PROMPTS[index] && (
                  <span className="absolute bottom-0 left-0 right-0 bg-black/70 px-2 py-1 text-[11px] font-medium text-white">
                    {index + 1}. {GUIDED_SHOT_PROMPTS[index].label}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => removePhoto(index)}
                  className="absolute right-2 top-2 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white opacity-100 transition hover:bg-red-600 sm:opacity-0 sm:group-hover:opacity-100"
                  aria-label={t('live_property_capture.remove_property_photo', 'Remove property photo {{number}}', { number: index + 1 })}
                >
                  <FaTrash className="text-sm" />
                </button>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={clearPhotos}
            className="inline-flex items-center gap-2 text-sm font-medium text-red-600 hover:text-red-700"
          >
            <FaTrash className="text-xs" />
            {t('live_property_capture.clear_captured_photos', 'Clear captured photos')}
          </button>
        </div>
      ) : (
        <div className="flex min-h-32 flex-col items-center justify-center rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
          <FaImages className="mb-2 text-2xl text-gray-400" />
          {t('live_property_capture.no_property_photo_captured', 'No property photo captured yet.')}
        </div>
      )}
    </section>
  );
};

export default LivePropertyPhotoCapture;
