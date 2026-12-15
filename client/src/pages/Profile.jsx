import CallSoundSettings from '../components/calls/CallSoundSettings';
import {usePhotoInstructions} from '../hooks/usePhotoInstructions';
import {createLiveFaceMesh} from '../utils/liveFaceMesh';
import UserAvatar from '../components/common/UserAvatar';
import AssistedPasswordForm from '../components/common/AssistedPasswordForm';
import ChangePhoneNumber from '../components/auth/ChangePhoneNumber';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';
import BackToDashboard from '../components/common/BackToDashboard';
import AppealModal from '../components/common/AppealModal';
import { QRCodeSVG } from 'qrcode.react';
import { useTour } from '../hooks/useTour';
import {
  getTourDashboardRoute,
  getTourDashboardType,
  getTourStepsByUserRole,
} from '../config/tourConfig';
import { getWorkflowToursByUserRole } from '../config/tourWorkflows';

const DEFAULT_LIVENESS = {
  faceDetected: false,
  centered: false,
  blink: false,
  mouthOpen: false,
  headLeft: false,
  headRight: false,
  movedCloser: false,
  movedFarther: false,
};

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const computeEAR = (landmarks, eyeIdx) => {
  const [p1, p2, p3, p4, p5, p6] = eyeIdx.map((i) => landmarks[i]);
  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) return 0;
  const vertical = distance(p2, p6) + distance(p3, p5);
  const horizontal = distance(p1, p4);
  if (!horizontal) return 0;
  return vertical / (2 * horizontal);
};

const Profile = () => {
  const POST_VERIFY_REDIRECT_KEY = 'pending_unlock_redirect';
  const { user, updateUser } = useAuth();
  const {
    replayTour,
    startTour,
    userTourData,
    showTourOverlay,
  } = useTour();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t, i18n } = useTranslation();

  const [photoConsent,setPhotoConsent] = useState(false);
  const [passport, setPassport] = useState(null);
  const [passportPreview, setPassportPreview] = useState('');
  const [uploading, setUploading] = useState(false);
  const [photoSaveError, setPhotoSaveError] = useState('');
  const autoSavedPhoto = useRef(null);
  const savePhotoRef = useRef(null);
  const [pendingRedirect, setPendingRedirect] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [livenessError, setLivenessError] = useState('');
  const [livenessChecks, setLivenessChecks] = useState(DEFAULT_LIVENESS);
  const [faceBox, setFaceBox] = useState(null);
  const [faceMeshReady, setFaceMeshReady] = useState(false);
  const [liveCaptureToken, setLiveCaptureToken] = useState('');
  const [editingProfile, setEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [showAppealModal, setShowAppealModal] = useState(false);
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpLoading, setTotpLoading] = useState(true);
  const [totpSetup, setTotpSetup] = useState(null);
  const [totpConfirmCode, setTotpConfirmCode] = useState('');
  const [totpConfirming, setTotpConfirming] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState(null);
  const [disableTotpMode, setDisableTotpMode] = useState(false);
  const [totpDisableCode, setTotpDisableCode] = useState('');
  const [totpDisabling, setTotpDisabling] = useState(false);
  const [profileForm, setProfileForm] = useState({
    full_name: '',
    phone: '',
  });
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const faceMeshRef = useRef(null);
  const detectionLoopRef = useRef(null);
  const detectionEnabledRef = useRef(false);
  const metricsRef = useRef({
    baselineEar: null,
    eyesClosed: false,
    baseArea: null,
  });
  const autoCaptureTriggeredRef = useRef(false);
  const photoRunRef = useRef(0);

  const canCaptureLive = useMemo(() => (
    livenessChecks.faceDetected &&
    livenessChecks.centered &&
    livenessChecks.blink &&
    livenessChecks.mouthOpen &&
    livenessChecks.headLeft &&
    livenessChecks.headRight &&
    livenessChecks.movedCloser &&
    livenessChecks.movedFarther
  ), [livenessChecks]);

  const missingChecks = useMemo(() => {
    const checks = [];
    if (!livenessChecks.faceDetected) checks.push('Face not detected');
    if (!livenessChecks.centered) checks.push('Center your face in the frame');
    if (!livenessChecks.blink) checks.push('Blink your eyes once');
    if (!livenessChecks.mouthOpen) checks.push('Open your mouth once');
    if (!livenessChecks.headLeft) checks.push('Turn your head left');
    if (!livenessChecks.headRight) checks.push('Turn your head right');
    if (!livenessChecks.movedCloser) checks.push('Move closer to camera');
    if (!livenessChecks.movedFarther) checks.push('Move farther from camera');
    return checks;
  }, [livenessChecks]);
  const photoVoice = usePhotoInstructions(canCaptureLive ? 'Photo checks complete. Hold still.' : (missingChecks[0] === 'Face not detected' ? 'Face forward in good light. Keep only your face in the frame.' : missingChecks[0]), showCameraModal && cameraActive && faceMeshReady, i18n?.language);


  useEffect(() => {
    const loadTotpStatus = async () => {
      try {
        const res = await api.get('/auth/2fa/status');
        setTotpEnabled(res.data?.data?.totp_enabled === true);
      } catch {
        // ignore — status card hides behind defaults
      } finally {
        setTotpLoading(false);
      }
    };
    loadTotpStatus();
  }, []);

  const startTotpSetup = async () => {
    try {
      const res = await api.post('/auth/2fa/totp/setup');
      setTotpSetup(res.data?.data || null);
      setTotpConfirmCode('');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not start setup');
    }
  };

  const confirmTotp = async () => {
    if (totpConfirmCode.length < 6) return;
    setTotpConfirming(true);
    try {
      const res = await api.post('/auth/2fa/totp/confirm', { code: totpConfirmCode });
      setRecoveryCodes(res.data?.data?.recovery_codes || []);
      setTotpSetup(null);
      setTotpEnabled(true);
      setTotpConfirmCode('');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not confirm the code');
    } finally {
      setTotpConfirming(false);
    }
  };

  const cancelTotpSetup = () => {
    setTotpSetup(null);
    setTotpConfirmCode('');
  };

  const disableTotp = async () => {
    setTotpDisabling(true);
    try {
      const body = { code: totpDisableCode.trim() };
      if (totpDisableCode.trim().length > 6) {
        delete body.code;
        body.recovery_code = totpDisableCode.trim();
      }
      await api.post('/auth/2fa/totp/disable', body);
      setTotpEnabled(false);
      setDisableTotpMode(false);
      setTotpDisableCode('');
      toast.success('Two-factor authentication disabled');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not disable two-factor authentication');
    } finally {
      setTotpDisabling(false);
    }
  };

  useEffect(() => {
    const nextFromQuery = searchParams.get('next');
    if (nextFromQuery && nextFromQuery.startsWith('/')) {
      localStorage.setItem(POST_VERIFY_REDIRECT_KEY, nextFromQuery);
      setPendingRedirect(nextFromQuery);
      return;
    }

    const storedTarget = localStorage.getItem(POST_VERIFY_REDIRECT_KEY);
    if (storedTarget && storedTarget.startsWith('/')) {
      setPendingRedirect(storedTarget);
      return;
    }

    setPendingRedirect(null);
  }, [searchParams]);

  useEffect(() => {
    if (!pendingRedirect || !user?.identity_verified) return;
    localStorage.removeItem(POST_VERIFY_REDIRECT_KEY);
    navigate(pendingRedirect, { replace: true });
  }, [pendingRedirect, user?.identity_verified, navigate]);

  useEffect(() => {
    if (!pendingRedirect || user?.identity_verified) return;

    const interval = setInterval(async () => {
      try {
        const res = await api.get('/auth/me');
        if (!res.data?.success) return;

        const latestUser = res.data.data;
        updateUser(latestUser);

        if (latestUser?.identity_verified) {
          localStorage.removeItem(POST_VERIFY_REDIRECT_KEY);
          toast.success('Identity verified. Redirecting to property unlock payment...');
          navigate(pendingRedirect, { replace: true });
        }
      } catch (error) {
        console.error('Identity status polling failed:', error);
      }
    }, 8000);

    return () => clearInterval(interval);
  }, [pendingRedirect, user?.identity_verified, navigate, updateUser]);

  useEffect(() => {
    setProfileForm({
      full_name: user?.full_name || '',
      phone: user?.phone || '',
    });
  }, [user?.full_name, user?.phone]);

  useEffect(() => {
    return () => {
      photoRunRef.current += 1;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
      if (detectionLoopRef.current) {
        cancelAnimationFrame(detectionLoopRef.current);
      }
      if (faceMeshRef.current?.close) {
        faceMeshRef.current.close();
      }
      if (passportPreview) {
        URL.revokeObjectURL(passportPreview);
      }
    };
  }, [passportPreview]);

  const stopCamera = useCallback(() => {
    photoRunRef.current += 1;
    detectionEnabledRef.current = false;
    if (detectionLoopRef.current) {
      cancelAnimationFrame(detectionLoopRef.current);
      detectionLoopRef.current = null;
    }
    if (faceMeshRef.current?.close) {
      faceMeshRef.current.close();
      faceMeshRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraLoading(false);
    setFaceMeshReady(false);
    setFaceBox(null);
    setLivenessChecks(DEFAULT_LIVENESS);
    setLivenessError('');
    autoCaptureTriggeredRef.current = false;
    metricsRef.current = {
      baselineEar: null,
      eyesClosed: false,
      baseArea: null,
    };
  }, []);

  const handleFaceResults = useCallback((results) => {
    const landmarks = results?.multiFaceLandmarks?.[0];
    if (!landmarks) {
      setFaceBox(null);
      setLivenessChecks((prev) => ({
        ...prev,
        faceDetected: false,
        centered: false,
      }));
      return;
    }

    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    landmarks.forEach((p) => {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    });

    const faceWidth = Math.max(maxX - minX, 0.0001);
    const faceHeight = Math.max(maxY - minY, 0.0001);
    const faceArea = faceWidth * faceHeight;
    const faceCenterX = minX + faceWidth / 2;
    const faceCenterY = minY + faceHeight / 2;

    const centered =
      faceCenterX > 0.35 &&
      faceCenterX < 0.65 &&
      faceCenterY > 0.3 &&
      faceCenterY < 0.7;

    setFaceBox({
      left: `${Math.max(minX * 100, 0)}%`,
      top: `${Math.max(minY * 100, 0)}%`,
      width: `${Math.min(faceWidth * 100, 100)}%`,
      height: `${Math.min(faceHeight * 100, 100)}%`,
    });

    const nose = landmarks[1];
    const noseOffset = nose ? (nose.x - faceCenterX) : 0;

    const leftEar = computeEAR(landmarks, [33, 160, 158, 133, 153, 144]);
    const rightEar = computeEAR(landmarks, [362, 385, 387, 263, 373, 380]);
    const ear = (leftEar + rightEar) / 2;

    if (!metricsRef.current.baselineEar && ear > 0) {
      metricsRef.current.baselineEar = ear;
    } else if (ear > 0 && metricsRef.current.baselineEar) {
      metricsRef.current.baselineEar = Math.max(metricsRef.current.baselineEar, ear);
    }

    const earBaseline = metricsRef.current.baselineEar || ear || 0;
    const eyeClosedThreshold = earBaseline * 0.72;
    const eyeOpenThreshold = earBaseline * 0.9;

    let blink = false;
    if (ear > 0 && earBaseline > 0) {
      if (ear < eyeClosedThreshold) {
        metricsRef.current.eyesClosed = true;
      } else if (metricsRef.current.eyesClosed && ear > eyeOpenThreshold) {
        blink = true;
        metricsRef.current.eyesClosed = false;
      }
    }

    const upperLip = landmarks[13];
    const lowerLip = landmarks[14];
    const mouthLeft = landmarks[78];
    const mouthRight = landmarks[308];
    let mouthOpen = false;
    if (upperLip && lowerLip && mouthLeft && mouthRight) {
      const mouthOpenRatio = distance(upperLip, lowerLip) / Math.max(distance(mouthLeft, mouthRight), 0.0001);
      mouthOpen = mouthOpenRatio > 0.2;
    }

    if (!metricsRef.current.baseArea) {
      metricsRef.current.baseArea = faceArea;
    }

    const baseArea = metricsRef.current.baseArea || faceArea;
    const movedCloser = faceArea > baseArea * 1.18;
    const movedFarther = faceArea < baseArea * 0.84;

    setLivenessChecks((prev) => ({
      faceDetected: true,
      centered,
      blink: prev.blink || blink,
      mouthOpen: prev.mouthOpen || mouthOpen,
      headLeft: prev.headLeft || noseOffset < -0.03,
      headRight: prev.headRight || noseOffset > 0.03,
      movedCloser: prev.movedCloser || movedCloser,
      movedFarther: prev.movedFarther || movedFarther,
    }));
  }, []);

  const runDetectionLoop = useCallback(async () => {
    if (!detectionEnabledRef.current) return;
    const video = videoRef.current;
    if (video && video.readyState >= 2 && faceMeshRef.current) {
      try {
        await faceMeshRef.current.send({ image: video });
      } catch (error) {
        detectionEnabledRef.current = false;
        setLivenessError('Face checks could not finish. Close the camera and try again.');
        return;
      }
    }
    detectionLoopRef.current = requestAnimationFrame(runDetectionLoop);
  }, []);

  const initFaceMesh = useCallback(async () => {
    setLivenessError('');
    setFaceMeshReady(false);
    const run = photoRunRef.current;

    try {
      if (typeof window === 'undefined') return;

      const faceMesh = await createLiveFaceMesh();
      if (run !== photoRunRef.current) {faceMesh.close(); return;}

      faceMesh.setOptions({
        maxNumFaces: 1,
        refineLandmarks: true,
        minDetectionConfidence: 0.6,
        minTrackingConfidence: 0.6,
      });
      faceMesh.onResults(handleFaceResults);

      faceMeshRef.current = faceMesh;
      detectionEnabledRef.current = true;
      setFaceMeshReady(true);
      runDetectionLoop();
    } catch (error) {
      if (run !== photoRunRef.current) return;
      console.error('FaceMesh init failed:', error);
      setLivenessError('Live checks unavailable. Use a supported browser and stable internet.');
      setFaceMeshReady(false);
    }
  }, [handleFaceResults, runDetectionLoop]);

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera is not supported on this device/browser.');
      return;
    }

    setCameraError('');
    setCameraLoading(true);
    try {
      // Always open camera first; secure session token can be requested at upload time.
      setLiveCaptureToken('');

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'user' } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setLivenessChecks(DEFAULT_LIVENESS);
      setFaceBox(null);
      setLivenessError('');
      metricsRef.current = {
        baselineEar: null,
        eyesClosed: false,
        baseArea: null,
      };
      autoCaptureTriggeredRef.current = false;
      setCameraActive(true);
      setShowCameraModal(true);
    } catch (error) {
      console.error('Camera access failed:', error);
      if (error?.name === 'NotAllowedError') {
        setCameraError('Camera permission denied in Chrome. Allow camera access for this site and retry.');
      } else if (error?.name === 'NotFoundError') {
        setCameraError('No camera device found. Connect a camera and retry.');
      } else if (error?.name === 'NotReadableError') {
        setCameraError('Camera is busy in another app. Close other apps using camera and retry.');
      } else {
        setCameraError('Unable to Capture. Allow camera permission and try again.');
      }
    } finally {
      setCameraLoading(false);
    }
  };

  const requestLiveCaptureSession = useCallback(async () => {
    try {
      const sessionRes = await api.post('/users/verification/live-capture/session');
      const nextToken = sessionRes?.data?.data?.token;
      if (!sessionRes?.data?.success || !nextToken) {
        return '';
      }
      setLiveCaptureToken(nextToken);
      return nextToken;
    } catch (error) {
      console.error('Live capture session request failed:', error);
      return '';
    }
  }, []);

  const setPassportFromFile = useCallback((file) => {
    if (!file) return;
    setPassport(file);
    setPassportPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  }, []);

  const captureFromCamera = useCallback(async () => {
    if (!canCaptureLive) {
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 720;
    canvas.height = video.videoHeight || 1280;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob((blob) => {
      if (!blob) {
        toast.error('Could not capture image. Please try again.');
        return;
      }

      const file = new File([blob], `passport-capture-${Date.now()}.jpg`, {
        type: 'image/jpeg',
      });
      setPassportFromFile(file);
      setShowCameraModal(false);
      stopCamera();
    }, 'image/jpeg', 0.92);
  }, [canCaptureLive, setPassportFromFile, stopCamera]);

  useEffect(() => {
    if (!showCameraModal || !cameraActive || !streamRef.current || !videoRef.current) return;

    videoRef.current.srcObject = streamRef.current;
    videoRef.current.play().catch((error) => {
      console.error('Video play failed:', error);
    });
  }, [showCameraModal, cameraActive]);

  useEffect(() => {
    if (!showCameraModal || !cameraActive) return undefined;

    let cancelled = false;
    const setup = async () => {
      await initFaceMesh();
      if (cancelled) return;
    };

    setup();

    return () => {
      cancelled = true;
      detectionEnabledRef.current = false;
      if (detectionLoopRef.current) {
        cancelAnimationFrame(detectionLoopRef.current);
        detectionLoopRef.current = null;
      }
      if (faceMeshRef.current?.close) {
        faceMeshRef.current.close();
        faceMeshRef.current = null;
      }
      setFaceMeshReady(false);
      setFaceBox(null);
      autoCaptureTriggeredRef.current = false;
    };
  }, [showCameraModal, cameraActive, initFaceMesh]);

  useEffect(() => {
    if (!showCameraModal || !cameraActive || !canCaptureLive) return undefined;
    if (autoCaptureTriggeredRef.current) return undefined;

    autoCaptureTriggeredRef.current = true;
    const timer = setTimeout(() => {
      captureFromCamera();
    }, 650);

    return () => clearTimeout(timer);
  }, [showCameraModal, cameraActive, canCaptureLive, captureFromCamera]);

  const handleUpload = async () => {
    if (!passport) {
      toast.error('Capture a live passport photo first.');
      return;
    }

    setPhotoSaveError('');
    setUploading(true);
    try {
      let tokenToUse = liveCaptureToken;
      if (!tokenToUse) {
        tokenToUse = await requestLiveCaptureSession();
      }

      const sendUpload = async (token) => {
        if (!token) throw Error('Could not start a secure photo session. Please try again.');
        setLiveCaptureToken('');
        const formData = new FormData();
        formData.append('passport', passport);
        formData.append('capture_source', 'live_camera');
        formData.append('biometric_consent',photoConsent ? 'true' : 'false');
        formData.append('biometric_consent_version','local-face-2026-11');
        if (token) {
          formData.append('live_capture_token', token);
        }

        return api.post('/users/upload-passport', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      };

      let res;
      try {
        res = await sendUpload(tokenToUse);
      } catch (error) {
        const isSessionError =
          error?.response?.status === 403 &&
          (error?.response?.data?.message || '').toLowerCase().includes('live capture session');

        if (!isSessionError) throw error;

        const refreshedToken = await requestLiveCaptureSession();
        if (!refreshedToken) throw error;
        tokenToUse = refreshedToken;
        res = await sendUpload(tokenToUse);
      }

      if (res.data?.success !== true) throw Error(res.data?.message || 'Photo was not saved. Please try again.');
      if (res.data?.success) {
        toast.success(t(res.data.verification_pending ? 'profile.photo_review_pending' : 'profile.upload_success'));
        if (res.data.user) {
          updateUser(res.data.user);
        }
        setPassport(null);
        setLiveCaptureToken('');
        if (passportPreview) {
          URL.revokeObjectURL(passportPreview);
          setPassportPreview('');
        }
        if (pendingRedirect && !res.data.user?.identity_verified) {
          toast.info('Document uploaded. Waiting for admin verification before redirect to payment.');
        }
      }
    } catch (err) {
      setPhotoSaveError(err?.response?.data?.message || t('profile.upload_failed'));
      toast.error(err?.response?.data?.message || t('profile.upload_failed'));
    } finally {
      setUploading(false);
    }
  };

  savePhotoRef.current = handleUpload;
  useEffect(() => {
    if (passport && autoSavedPhoto.current !== passport) {
      autoSavedPhoto.current = passport;
      savePhotoRef.current();
    }
  }, [passport]);

  const handleProfileInputChange = (field) => (event) => {
    const value = event.target.value;
    setProfileForm((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleProfileSave = async () => {
    const fullName = profileForm.full_name?.trim();
    const nextPhone = profileForm.phone?.trim();

    if (!fullName) {
      toast.error('Full name is required.');
      return;
    }

    if (!nextPhone) {
      toast.error('Phone number is required.');
      return;
    }

    const payload = { full_name: fullName };
    if (nextPhone !== String(user?.phone || '').trim()) {
      payload.phone = nextPhone;
    }

    setSavingProfile(true);
    try {
      const res = await api.put('/users/profile', payload);
      if (res.data?.success && res.data?.data) {
        updateUser(res.data.data);
      }
      toast.success('Account information updated.');
      setEditingProfile(false);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to update account information.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleReplayTour = () => {
    if (!user) return;

    const tourRole = user.is_recruitment_admin === true && user.user_type !== 'super_admin'
      ? 'recruitment_admin'
      : user.user_type;
    const tourSteps = getTourStepsByUserRole(tourRole, t, { user });
    const dashboardType = getTourDashboardType(tourRole);
    const targetPath = tourSteps[0]?.route || getTourDashboardRoute(tourRole);

    replayTour(dashboardType, tourSteps);
    if (window.location.pathname !== targetPath.split('?')[0]) {
      navigate(targetPath);
    }
  };

  const effectiveTourRole = user?.is_recruitment_admin === true && user?.user_type !== 'super_admin'
    ? 'recruitment_admin'
    : user?.user_type;
  const workflowTours = getWorkflowToursByUserRole(effectiveTourRole, t);

  const handleStartWorkflowTour = (workflow) => {
    if (!workflow?.steps?.length) return;
    const tourKey = `workflow_${workflow.id}`;
    startTour(tourKey, workflow.steps, {
      source: 'profile_workflow_library',
      workflowKey: workflow.id,
    });
    const targetPath = workflow.steps[0]?.route;
    if (targetPath && window.location.pathname !== targetPath.split('?')[0]) {
      navigate(targetPath);
    }
  };

  return (
    <div className="container mx-auto px-4 py-8 max-w-3xl">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-6 py-2">
          <div className="flex items-center gap-3"><UserAvatar photo={user?.passport_photo_url} name={user?.full_name} className="h-14 w-14 shrink-0 rounded-full object-cover" /><h1 className="text-2xl font-bold text-teal-700">{t('profile.title')}</h1></div>
        </div>
        <BackToDashboard />
      </div>

      <CallSoundSettings />
      <AssistedPasswordForm />
      <div className="card mb-6" data-tour-id="profile-details-workflow">
        <h2 className="font-semibold mb-4">{t('profile.account_title')}</h2>
        <div className="space-y-3 text-sm">
          <div>
            <strong>{t('profile.name')}:</strong>
            {editingProfile ? (
              <input
                type="text"
                className="input mt-1"
                value={profileForm.full_name}
                onChange={handleProfileInputChange('full_name')}
              />
            ) : (
              <span className="ml-2">{user?.full_name}</span>
            )}
          </div>
          <div>
            <strong>{t('profile.email')}:</strong>
            <span className="ml-2">{user?.email || t('profile.not_provided')}</span>
          </div>
          <div>
            <strong>{t('profile.phone')}:</strong>
            {editingProfile && !user?.phone_verified ? (
              <input
                type="tel"
                className="input mt-1"
                value={profileForm.phone}
                onChange={handleProfileInputChange('phone')}
              />
            ) : (
              <span className="ml-2 inline-flex flex-wrap items-center gap-2">
                <span>{user?.phone || t('profile.not_provided')}</span>
                {user?.phone ? (
                  user?.phone_verified ? (
                    <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-700">
                      {t('profile.phone_verified_badge', 'Verified')}
                    </span>
                  ) : (
                    <>
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                        {t('profile.phone_unverified_badge', 'Not verified')}
                      </span>
                      <button
                        type="button"
                        className="btn btn-outline px-3 py-1 text-xs"
                        onClick={() => navigate('/verify-phone')}
                      >
                        {t('verify_phone.title', 'Verify Phone')}
                      </button>
                    </>
                  )
                ) : null}
              </span>
            )}
          </div>
          {user?.user_type !== 'super_admin' && user?.id && <div><strong>Account ID</strong> <span>#{user.id}</span></div>}
          {user?.phone_verified && <ChangePhoneNumber onChanged={fields => {
            updateUser({ ...user, ...fields });
            toast.success('Phone number changed and verified.');
          }} />}
          <div><strong>{t('profile.nin')}:</strong> <span className="ml-2">{user?.nin || t('profile.not_provided')}</span></div>
          <div><strong>{t('profile.role')}:</strong> <span className="ml-2">{user?.user_type}</span></div>
          {editingProfile && (
            <p className="text-xs text-gray-500">{t('profile.locked_fields')}</p>
          )}
        </div>

        <div className="mt-4 flex justify-center gap-3">
          {editingProfile ? (
            <>
              <button
                type="button"
                className="btn btn-primary w-full sm:w-48"
                onClick={handleProfileSave}
                disabled={savingProfile}
              >
                {savingProfile ? t('common.saving') : t('profile.save_changes')}
              </button>
              <button
                type="button"
                className="btn btn-secondary w-full sm:w-32"
                onClick={() => {
                  setEditingProfile(false);
                  setProfileForm({
                    full_name: user?.full_name || '',
                    phone: user?.phone || '',
                  });
                }}
                disabled={savingProfile}
              >
                {t('common.cancel')}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-secondary w-full sm:w-72"
              onClick={() => setEditingProfile(true)}
            >
              {t('profile.edit_information')}
            </button>
          )}
        </div>
      </div>

      {/* Two-Factor Security */}
      <div id="two-factor-security" className="card mb-6 scroll-mt-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold text-gray-900">
              {t('profile.totp_title', 'Two-Factor Security')}
            </h2>
            <p className="mt-1 text-sm text-gray-600">
              {t('profile.totp_desc', 'Protect withdrawals with an authenticator app (e.g. Google Authenticator). SMS codes are used automatically until you enable this.')}
            </p>
          </div>
          <span
            className={`w-fit rounded-full px-3 py-1 text-xs font-semibold ${
              totpEnabled
                ? 'bg-green-100 text-green-700'
                : 'bg-gray-100 text-gray-600'
            }`}
          >
            {totpEnabled
              ? t('profile.totp_enabled', 'Enabled')
              : t('profile.totp_disabled', 'SMS fallback active')}
          </span>
        </div>

        {!totpSetup && !recoveryCodes && (
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              className="btn btn-primary"
              onClick={startTotpSetup}
              disabled={totpLoading}
            >
              {totpLoading
                ? t('profile.totp_loading', 'Loading...')
                : totpEnabled
                  ? t('profile.totp_manage', 'Manage Authenticator')
                  : t('profile.totp_enable', 'Enable Authenticator App')}
            </button>
            {totpEnabled && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDisableTotpMode(true)}
              >
                {t('profile.totp_disable', 'Disable Two-Factor')}
              </button>
            )}
          </div>
        )}

        {totpSetup && !recoveryCodes && (
          <div className="mt-5 rounded-xl border border-indigo-100 bg-indigo-50/50 p-5">
            <h3 className="font-semibold text-gray-900">
              {t('profile.totp_setup_title', 'Scan with your authenticator app')}
            </h3>
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-gray-600">
              <li>{t('profile.totp_step1', 'Install Google Authenticator (or any TOTP app).')}</li>
              <li>{t('profile.totp_step2', 'Scan the QR code or enter the secret manually.')}</li>
              <li>{t('profile.totp_step3', 'Enter the 6-digit code the app shows to finish.')}</li>
            </ol>

            <div className="mt-4 flex flex-col items-start gap-5 sm:flex-row sm:items-center">
              <div className="rounded-xl bg-white p-3 shadow-sm">
                {totpSetup.otpauth_url ? (
                  <QRCodeSVG value={totpSetup.otpauth_url} size={180} level="M" />
                ) : null}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  {t('profile.totp_manual', 'Manual setup key')}
                </p>
                <p className="mt-1 break-all font-mono text-sm text-gray-800">{totpSetup.secret}</p>
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={totpConfirmCode}
                onChange={(e) => setTotpConfirmCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••••"
                className="input w-full sm:w-40"
              />
              <button
                type="button"
                className="btn btn-primary"
                onClick={confirmTotp}
                disabled={totpConfirming || totpConfirmCode.length < 6}
              >
                {totpConfirming
                  ? t('profile.totp_confirming', 'Confirming...')
                  : t('profile.totp_confirm', 'Confirm & Enable')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={cancelTotpSetup}
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}

        {recoveryCodes && (
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-5">
            <h3 className="font-semibold text-amber-900">
              {t('profile.recovery_title', 'Save your recovery codes')}
            </h3>
            <p className="mt-1 text-sm text-amber-800">
              {t('profile.recovery_desc', 'Store these somewhere safe. Each code works once — if you lose your phone, they are the only way back into your account.')}
            </p>
            <div className="mt-3 grid grid-cols-1 gap-1 font-mono text-sm text-gray-800 sm:grid-cols-2">
              {recoveryCodes.map((code, i) => (
                <code key={code} className="rounded bg-white/70 px-2 py-1">
                  {code}
                </code>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  navigator.clipboard?.writeText(recoveryCodes.join('\n'));
                  toast.success(t('profile.recovery_copied', 'Recovery codes copied'));
                }}
              >
                {t('profile.recovery_copy', 'Copy Codes')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setRecoveryCodes(null);
                  setTotpSetup(null);
                  setTotpEnabled(true);
                }}
              >
                {t('profile.recovery_done', "I've saved them")}
              </button>
            </div>
          </div>
        )}

        {disableTotpMode && (
          <div className="mt-5 rounded-xl border border-red-100 bg-red-50 p-5">
            <h3 className="font-semibold text-red-900">
              {t('profile.totp_disable_title', 'Disable Two-Factor Authentication')}
            </h3>
            <p className="mt-1 text-sm text-red-800">
              {t('profile.totp_disable_desc', 'Enter a code from your authenticator app, or one of your recovery codes, to confirm.')}
            </p>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                value={totpDisableCode}
                onChange={(e) => setTotpDisableCode(e.target.value)}
                placeholder={t('profile.totp_disable_placeholder', 'Authenticator or recovery code')}
                className="input w-full"
              />
              <button
                type="button"
                className="btn btn-danger"
                onClick={disableTotp}
                disabled={totpDisabling || totpDisableCode.trim().length < 6}
              >
                {totpDisabling
                  ? t('profile.totp_disabling', 'Disabling...')
                  : t('profile.totp_confirm_disable', 'Disable 2FA')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setDisableTotpMode(false);
                  setTotpDisableCode('');
                }}
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="card mb-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold text-gray-900">Devices & sessions</h2>
            <p className="mt-1 text-sm text-gray-600">
              See where your account is signed in, check each device&apos;s network address, and sign out anything you do not recognise.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary w-full sm:w-44"
            onClick={() => navigate('/profile/devices')}
          >
            Manage devices
          </button>
        </div>
      </div>

      <div className="card mb-6" data-tour-id="profile-tour-settings-workflow">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold text-gray-900">
              {t('tour.profile.title', 'Guided tours')}
            </h2>
            <p className="mt-1 text-sm text-gray-600">
              {t('tour.profile.description', 'Replay your dashboard guide or start a focused workflow.')}
            </p>
            {userTourData?.last_completed_at && (
              <p className="mt-2 text-xs text-gray-500">
                {t('tour.profile.last_completed', {
                  date: new Date(userTourData.last_completed_at).toLocaleDateString(),
                  defaultValue: 'Last completed {{date}}',
                })}
              </p>
            )}
          </div>
          <button
            type="button"
            className="btn btn-secondary w-full sm:w-44"
            onClick={handleReplayTour}
            disabled={showTourOverlay}
          >
            {t('tour.profile.replay', 'Replay dashboard tour')}
          </button>
        </div>

        {workflowTours.length > 0 && (
          <div className="mt-6 border-t border-slate-200 pt-5">
            <h3 className="text-sm font-bold text-slate-900">
              {t('tour.profile.workflow_library', 'Focused workflow guides')}
            </h3>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              {t('tour.profile.workflow_library_description', 'Practice a complete task with safe, contextual guidance. Tours never submit payments or forms for you.')}
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {workflowTours.map((workflow) => (
                <article
                  key={workflow.id}
                  className="flex h-full flex-col rounded-2xl border border-slate-200 bg-slate-50 p-4"
                >
                  <h4 className="text-sm font-bold text-slate-900">{workflow.title}</h4>
                  <p className="mt-1 flex-1 text-xs leading-5 text-slate-600">
                    {workflow.description}
                  </p>
                  <button
                    type="button"
                    className="btn btn-secondary mt-3 w-full"
                    onClick={() => handleStartWorkflowTour(workflow)}
                    disabled={showTourOverlay}
                  >
                    {t('tour.profile.start_workflow', 'Start workflow guide')}
                  </button>
                </article>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="card" data-tour-id="profile-verification-workflow">
        <h2 className="font-semibold mb-4">{t('profile.verify_title')}</h2>

        {user?.identity_verification_status === 'revalidation_required' && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <p className="font-semibold">Credential revalidation is in progress.</p>
            <p className="mt-1">
              Capture and upload the new live photo if it was requested, then return to the revalidation form.
            </p>
            <button
              type="button"
              onClick={() => navigate('/verification-status')}
              className="mt-3 font-semibold text-amber-900 underline"
            >
              Return to Revalidation Request
            </button>
          </div>
        )}

        {user?.identity_verification_status === 'rejected' && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {t('profile.rejected_text')}
          </div>
        )}

        {user?.identity_verification_status === 'rejected' && (
          <div className="mb-4">
            <button
              onClick={() => setShowAppealModal(true)}
              className="btn btn-warning w-full sm:w-72"
              type="button"
            >
              Appeal Rejection
            </button>
          </div>
        )}

        {user?.identity_verified ? (
          <div className="text-green-600 font-semibold">
            {t('profile.verified')}
          </div>
        ) : (
          <>
            <div className="mb-5 rounded-xl border border-gray-200 bg-gray-50 p-4">
              <h3 className="text-base font-semibold text-gray-900 mb-2">{t('profile.live_capture_title')}</h3>
              <p className="text-sm text-gray-700">{t('profile.verify_text')}</p>
              <div className="mt-3 text-sm text-gray-600 space-y-1">
                <p>{t('profile.live_step_1')}</p>
                <p>{t('profile.live_step_2')}</p>
                <p>{t('profile.live_step_3')}</p>
              </div>
            </div>

            <div className="mb-4">
              <div className="flex justify-center">
                {!cameraActive ? (
                  <button
                    onClick={startCamera}
                    disabled={cameraLoading || uploading}
                    className="btn btn-secondary w-full sm:w-72"
                    type="button"
                  >
                    {cameraLoading ? t('profile.opening_camera') : t('profile.capture')}
                  </button>
                ) : (
                  <button
                    onClick={() => setShowCameraModal(true)}
                    className="btn btn-secondary w-full sm:w-72"
                    type="button"
                  >
                    {t('profile.open_live_camera')}
                  </button>
                )}
              </div>
            </div>

            {cameraError && (
              <p className="text-sm text-red-600 mb-4">{cameraError}</p>
            )}

            <label className="my-4 flex items-start gap-3 text-sm text-gray-700"><input type="checkbox" checked={photoConsent} onChange={event=>setPhotoConsent(event.target.checked)} className="mt-1 h-5 w-5 shrink-0" /><span>{t('profile.face_gallery_consent')}</span></label>
            {uploading && <p role="status" className="mt-3 text-center">{t('profile.saving_photo', 'Saving your photo…')}</p>}
            {photoSaveError && <p role="alert" className="mt-3 text-center text-red-700">{photoSaveError}</p>}
            {passportPreview && (
              <div className="mb-5 rounded-xl border border-gray-200 p-4 bg-white">
                <p className="text-sm font-medium text-gray-700 mb-3">{t('profile.captured_preview')}</p>
                <img
                  src={passportPreview}
                  alt="Passport preview"
                  className="w-full max-w-xs rounded-lg border mx-auto"
                />
                <div className="mt-3 text-xs text-gray-500 text-center">
                  {t('profile.preview_hint')}
                </div>
              </div>
            )}

            {passport && photoSaveError && (
              <div className="mt-3 flex justify-center">
                <button
                  onClick={handleUpload}
                  disabled={uploading || !passport}
                  className="btn btn-primary w-full sm:w-72"
                >
                  {t('profile.retry_photo_save', 'Try saving photo again')}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {showCameraModal && cameraActive && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-2 sm:p-4">
          <div className="account-capture max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl p-3 sm:p-4">
            <div className="mb-3 text-center">
              <h3 className="text-white font-semibold text-lg">{t('profile.live_capture_title')}</h3>
              <p className="text-zinc-300 text-sm">{t('profile.camera_guide')}</p>
            </div>

            <div className="relative h-[34vh] sm:h-[42vh] overflow-hidden rounded-xl border border-white/20 bg-black">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-full w-full object-contain"
              />

              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div
                  className={`h-[78%] w-[65%] border-2 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.35)] ${canCaptureLive ? 'border-green-400' : 'border-white'}`}
                />
              </div>

              {faceBox && (
                <div
                  className="absolute border-2 border-green-500 rounded-md pointer-events-none"
                  style={{
                    left: faceBox.left,
                    top: faceBox.top,
                    width: faceBox.width,
                    height: faceBox.height,
                  }}
                />
              )}

            </div>

            <div className="mt-3 rounded-xl bg-black/40 px-3 py-3 text-xs text-white text-center">
              <div className="font-semibold mb-2">
                {faceMeshReady ? 'Live Checks' : 'Initializing live checks...'}
              </div>
              <div className="grid grid-cols-2 gap-2 justify-items-center">
                <span>{livenessChecks.faceDetected ? 'Done' : 'Pending'} Face</span>
                <span>{livenessChecks.centered ? 'Done' : 'Pending'} Center</span>
                <span>{livenessChecks.blink ? 'Done' : 'Pending'} Blink</span>
                <span>{livenessChecks.mouthOpen ? 'Done' : 'Pending'} Mouth</span>
                <span>{livenessChecks.headLeft ? 'Done' : 'Pending'} Head Left</span>
                <span>{livenessChecks.headRight ? 'Done' : 'Pending'} Head Right</span>
                <span>{livenessChecks.movedCloser ? 'Done' : 'Pending'} Move Closer</span>
                <span>{livenessChecks.movedFarther ? 'Done' : 'Pending'} Move Farther</span>
              </div>
            </div>

            <div className="mt-3 text-center text-white text-sm">
              {canCaptureLive
                ? 'Liveness checks passed. Capturing now...'
                : (missingChecks[0] || 'Center your face inside the frame.')}
            </div>

            <div className="mt-3 flex justify-center gap-3 text-sm text-white">
              <button type="button" onClick={photoVoice.toggle}>{photoVoice.enabled ? 'Mute instructions' : 'Read instructions aloud'}</button>
              {photoVoice.enabled && <button type="button" onClick={photoVoice.repeat}>Repeat instruction</button>}
            </div>
            {livenessError && (
              <div className="mt-2 text-center text-red-300 text-sm">
                {livenessError}
              </div>
            )}

            <div className="mt-3 flex justify-center">
              <button
                type="button"
                className="btn btn-secondary w-full sm:w-48"
                onClick={() => setShowCameraModal(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {showAppealModal && (
        <AppealModal
          appealType="verification"
          targetId={user.id}
          onClose={() => setShowAppealModal(false)}
          onSuccess={async () => {
            try {
              const res = await api.get('/auth/me');
              if (res.data?.success) {
                updateUser(res.data.data);
                toast.success('Appeal submitted successfully');
              }
            } catch {
              toast.error('Appeal submitted, but we could not refresh your status. Please refresh the page.');
            }
          }}
        />
      )}
    </div>
  );
};

export default Profile;
