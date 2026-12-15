import './WorkspaceJourney.css';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useTranslation } from 'react-i18next';
import MapPicker from '../components/MapPicker';
import { DamageReportButton } from '../components/damage';
import { propertyService } from '../services/propertyService';
import { useAuth } from '../hooks/useAuth';
import BackToDashboard from '../components/common/BackToDashboard';
import LivePropertyPhotoCapture from '../components/properties/LivePropertyPhotoCapture';
import LivePropertyClipCapture from '../components/properties/LivePropertyClipCapture';
import PropertyFeaturesForm from '../components/properties/PropertyFeaturesForm';
import ListingAssistancePanel from '../components/properties/ListingAssistancePanel';
import usePropertyDraft from '../hooks/usePropertyDraft';
import { normalizeRentInput, formatRentInput, rentAmountInWords } from '../utils/rentAmountInput';

const PROPERTY_TYPES = ['apartment', 'house', 'bungalow', 'duplex', 'studio', 'flat', 'room', 'short_let'];
const createSubmissionKey = () =>
  globalThis.crypto?.randomUUID?.() ||
  `web-${Date.now()}-${Math.random().toString(36).slice(2, 18)}`;
const INITIAL_FORM={title:'',description:'',state:'',state_id:'',lga_name:'',city:'',area:'',full_address:'',property_type:'',rent_amount:'',payment_frequency:'yearly',bedrooms:'',bathrooms:'',parking_spaces:'',amenities:'',is_available:true,latitude:'',longitude:''};

const AddProperty = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { user } = useAuth();
  const isAgent = user?.user_type === 'agent';

  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [validationMessage, setValidationMessage] = useState('');
  const [createdPropertyId, setCreatedPropertyId] = useState(null);
  const [clipUploadError, setClipUploadError] = useState('');
  const [submissionKey,setSubmissionKey] = useState(createSubmissionKey);
  const [form,setForm] = useState(INITIAL_FORM);
  const [locationOptions, setLocationOptions] = useState([]);
  const [images, setImages] = useState([]);
  const [imageCaptureTokens, setImageCaptureTokens] = useState([]);
  const stagedTokens = useRef(new Set());
  const [uploadProgress, setUploadProgress] = useState(null);
  const [clips, setClips] = useState([]);
  const [clipCaptureTokens, setClipCaptureTokens] = useState([]);
  const [captureClock, setCaptureClock] = useState(Date.now());
  useEffect(() => {
    if (!images.length && !clips.length) return;
    const timer = setInterval(() => setCaptureClock(Date.now()), 1000);
    setCaptureClock(Date.now());
    return () => clearInterval(timer);
  }, [images.length, clips.length]);
  const captureDeadline = Math.min(...[...images, ...clips].map(item => item.captureExpiresAt || Infinity));
  const captureMinutesLeft = Math.max(0, Math.ceil((captureDeadline - captureClock) / 60000));
  const [video, setVideo] = useState(null);
  const [structuredFeatures, setStructuredFeatures] = useState({});
  const locationPrefillAppliedRef = useRef(false);
  const activeCameraRelease = useRef(null);
  const submitting = useRef(false);
  const submissionAttempted = useRef(false);
  const videoDraftId=useRef(null);
  const [missingMedia,setMissingMedia]=useState([]);
  const captureDraftIds=useRef(new Map());
  const mediaDraftId=token=>{if(!captureDraftIds.current.has(token))captureDraftIds.current.set(token,createSubmissionKey());return captureDraftIds.current.get(token);};
  const snapshot=useMemo(()=>({submissionKey,form,structuredFeatures,submissionAttempted:submissionAttempted.current,createdPropertyId,media:[...images.map((file,i)=>({id:mediaDraftId(imageCaptureTokens[i]),kind:'photo',file,token:imageCaptureTokens[i],mimeType:file.type||'image/jpeg',name:file.name||'photo.jpg',expiresAt:file.captureExpiresAt||0,staged:stagedTokens.current.has(imageCaptureTokens[i])})),...clips.map((file,i)=>({id:mediaDraftId(clipCaptureTokens[i]),kind:'clip',file,token:clipCaptureTokens[i],mimeType:file.type||'video/mp4',name:file.name||'clip.mp4',expiresAt:file.captureExpiresAt||0})),...(video?[{id:videoDraftId.current,kind:'video',file:video,mimeType:video.type||'video/mp4',name:video.name||'video.mp4'}]:[]),...missingMedia]}),[submissionKey,form,structuredFeatures,images,imageCaptureTokens,clips,clipCaptureTokens,video,missingMedia,uploadProgress,createdPropertyId,loading]);
  const restoreDraft=d=>{captureDraftIds.current=new Map(d.media.filter(x=>x.token).map(x=>[x.token,x.id]));locationPrefillAppliedRef.current=true;setForm({...INITIAL_FORM,...d.form});setStructuredFeatures(d.structuredFeatures||{});setSubmissionKey(d.submissionKey);const photos=d.media.filter(x=>x.kind==='photo'&&x.file),movies=d.media.filter(x=>x.kind==='clip'&&x.file),other=d.media.find(x=>x.kind==='video'&&x.file);const restoreFile=x=>{x.file.captureExpiresAt=x.expiresAt;return x.file;};setImages(photos.map(restoreFile));setImageCaptureTokens(photos.map(x=>x.token));setClips(movies.map(restoreFile));setClipCaptureTokens(movies.map(x=>x.token));videoDraftId.current=other?.id||null;setVideo(other?.file||null);setMissingMedia(d.media.filter(x=>!x.file));stagedTokens.current=new Set(d.media.filter(x=>x.staged).map(x=>x.token));submissionAttempted.current=!!d.submissionAttempted;setCreatedPropertyId(d.createdPropertyId||null);setClipUploadError(d.createdPropertyId&&movies.length?'Optional clips may still need to be uploaded. Retry safely.':'');setStep(d.createdPropertyId?2:1);};
  const resetDraft=()=>{locationPrefillAppliedRef.current=false;captureDraftIds.current.clear();setForm(INITIAL_FORM);setStructuredFeatures({});setSubmissionKey(createSubmissionKey());setImages([]);setImageCaptureTokens([]);setClips([]);setClipCaptureTokens([]);videoDraftId.current=null;setVideo(null);setMissingMedia([]);setCreatedPropertyId(null);setStep(1);setClipUploadError('');stagedTokens.current.clear();submissionAttempted.current=false;};
  const draft=usePropertyDraft({user,snapshot,restore:restoreDraft,reset:resetDraft,initialForm:INITIAL_FORM,paused:loading});
  const claimCamera = useCallback((release) => {
    if (activeCameraRelease.current !== release && activeCameraRelease.current?.({ forOtherCamera: true }) === false) return false;
    activeCameraRelease.current = release;
    return true;
  }, []);
  useEffect(() => () => activeCameraRelease.current?.(), []);

  const selectedStateOption = useMemo(
    () => locationOptions.find((item) => String(item.id) === String(form.state_id)),
    [locationOptions, form.state_id]
  );
  const availableLgas = selectedStateOption?.lgas || [];

  useEffect(() => {
    let active = true;

    const loadLocationOptions = async () => {
      try {
        const response = await propertyService.getLocationOptions();

        if (!active) return;

        if (response?.success && Array.isArray(response.data)) {
          setLocationOptions(response.data);
          return;
        }

        setLocationOptions([]);
      } catch (error) {
        if (active) {
          setLocationOptions([]);
          toast.error('Failed to load property location options');
        }
      }
    };

    loadLocationOptions();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!draft.ready || locationPrefillAppliedRef.current || !locationOptions.length) {
      return;
    }

    const preferredStateId = String(user?.preferred_state_id || '');
    if (!preferredStateId) {
      return;
    }

    const preferredState = locationOptions.find(
      (item) => String(item.id) === preferredStateId
    );

    if (!preferredState) {
      return;
    }

    const preferredLga =
      preferredState.lgas.find(
        (item) =>
          String(item).toLowerCase() ===
          String(user?.preferred_lga_name || '').toLowerCase()
      ) || '';

    setForm((prev) => ({
      ...prev,
      state_id: preferredStateId,
      state: preferredState.state_name,
      lga_name: preferredLga,
    }));
    locationPrefillAppliedRef.current = true;
  }, [locationOptions, user?.preferred_lga_name, user?.preferred_state_id,draft.ready]);

  const handleChange = (e) => {
    setValidationMessage('');
    const { name, value, type, checked } = e.target;
    if (name === 'rent_amount') {
      setForm(prev => ({ ...prev, rent_amount: normalizeRentInput(value, prev.rent_amount) }));
      return;
    }

    if (name === 'state_id') {
      const nextState = locationOptions.find(
        (item) => String(item.id) === String(value)
      );

      setForm((prev) => ({
        ...prev,
        state_id: value,
        state: nextState?.state_name || '',
        lga_name: '',
      }));
      return;
    }

    setForm((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
  };

  const validateListing = () => {
    if(missingMedia.length)return t('add_property.missing_draft_media','Some draft captures are missing. Remove or retake them before submitting.');
    const requiredFields = { title: 'Title', description: 'Description', state_id: 'State', lga_name: 'LGA', city: 'City', area: 'Area', property_type: 'Property type', rent_amount: 'Rent amount', latitude: 'Latitude', longitude: 'Longitude' };
    const missing = Object.entries(requiredFields).filter(([key]) => !String(form[key] ?? '').trim()).map(([, label]) => label);
    if (missing.length) return 'Complete required fields: ' + missing.join(', ');
    if (!Number.isFinite(Number(form.rent_amount)) || Number(form.rent_amount) <= 0) return 'Enter a positive rent amount.';
    if (!['bedrooms', 'bathrooms', 'parking_spaces'].every(key => Number.isInteger(Number(form[key])) && Number(form[key]) >= 0)) return 'Enter valid whole numbers for room and parking counts.';
    if (!Number.isFinite(Number(form.latitude)) || Math.abs(Number(form.latitude)) > 90 || !Number.isFinite(Number(form.longitude)) || Math.abs(Number(form.longitude)) > 180) return 'Enter valid map coordinates.';
    if (images.length === 0) return 'Capture at least one live property image.';
    if (imageCaptureTokens.length !== images.length) return 'Retake the property images so every photo is verified as live.';
    if (clips.length !== clipCaptureTokens.length) return 'Retake clips that have not been verified or remove them.';
    const expired = images.map((photo, index) => photo.captureExpiresAt && photo.captureExpiresAt <= Date.now() ? index + 1 : null).filter(Boolean);
    if (!submissionAttempted.current && expired.length) return 'Retake expired photos: ' + expired.join(', ');
    return '';
  };

  const proceedToVerification = (e) => {
    e.preventDefault();
    const error = validateListing();
    if (error) { setValidationMessage(error); return toast.error(error); }
    setValidationMessage('');
    activeCameraRelease.current?.();
    setStep(2);
  };

  const submitProperty = async () => {
    if (submitting.current || createdPropertyId) return;
    const validationError = validateListing();
    if (validationError) { setValidationMessage(validationError); toast.error(validationError); setStep(1); return; }
    submitting.current = true;
    setLoading(true);
    let submissionPhase = 'photos';
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([key, value]) => {
        if (key === 'full_address' && !String(value).trim()) return;
        if (key === 'amenities') return;
        fd.append(key, ['bedrooms','bathrooms','parking_spaces'].includes(key) ? Number(value || 0) : value);
      });
      fd.append('submission_key', submissionKey);
      fd.append('tour_expected_clip_count', String(clips.length));
      fd.append('amenities', JSON.stringify(form.amenities ? form.amenities.split(',').map((item) => item.trim()).filter(Boolean) : []));
      fd.append('structured_features', JSON.stringify(structuredFeatures || {}));
      fd.append('image_capture_source', 'live_camera');
      fd.append('image_capture_tokens', JSON.stringify(imageCaptureTokens));
      fd.append('staged_photos', 'true');
      if (video) fd.append('video', video);
      let res = submissionAttempted.current ? await propertyService.getSubmission(submissionKey) : null;
      if (!res?.data?.id) {
        setUploadProgress(0);
        for (let i = 0; i < images.length; i++) {
          const token = imageCaptureTokens[i];
          if (!stagedTokens.current.has(token)) {
            const staged = await propertyService.stagePhoto(images[i], token);
            if (!staged?.success) throw new Error(staged?.message || 'Photo upload failed');
            stagedTokens.current.add(token);
          }
          setUploadProgress(Math.round((i + 1) / images.length * 100));
        }
        submissionAttempted.current = true;
        submissionPhase = 'listing';
        try { res = await propertyService.createProperty(fd); }
        catch (error) {
          if (error.response && ![408, 502, 504, 524].includes(error.response.status)) throw error;
          res = await propertyService.getSubmission(submissionKey).catch(() => null);
          if (!res?.data?.id) throw error;
        }
      }
      if (!res.success) return toast.error(res.message || t('add_property.failed'));

      // Clips attach to the new property. They are optional, so a clips problem
      // never fails a submitted listing.
      const createdId = res.data?.id;
      setCreatedPropertyId(createdId);
      setStep(2);
      let clipUploadFailed = false;
      if (createdId && clips.length && clipCaptureTokens.length === clips.length) {
        try {
          const clipResult = await propertyService.uploadClips(createdId, clips, clipCaptureTokens, []);
          if (clipResult?.success === false) throw new Error(clipResult.message || 'Optional clips could not be uploaded.');
          setClipUploadError('');
        } catch (error) {
          clipUploadFailed = true;
          setClipUploadError(error?.response?.data?.message || error?.message || 'Optional clips could not be uploaded.');
        }
      }

      if (clipUploadFailed) {
        toast.info('Your listing was submitted for review, but its optional clips still need to be uploaded.');
      } else {
        toast.success(res.message || t('add_property.success'));
        await draft.clear({submitted:true});
      }
    } catch (error) {
      if (error?.response?.data?.code === 'CAPTURE_SESSION_EXPIRED') { submissionAttempted.current = false; setStep(1); }
      if (!error.response || [408, 502, 504, 524].includes(error.response?.status)) {
        toast.error(submissionPhase === 'photos' ? t('add_property.photo_upload_interrupted', 'Photo upload was interrupted. Your draft is preserved. Retry to continue from the photos already uploaded.') : t('add_property.submission_uncertain', 'We could not confirm submission. Keep this form open and retry safely without creating a duplicate listing.'));
      } else {
        toast.error(error?.response?.data?.errors?.[0]?.msg || error?.response?.data?.message || t('add_property.failed'));
      }
    } finally {
      setUploadProgress(null);
      submitting.current = false;
      setLoading(false);
    }
  };

  const retryClipUpload = async () => {
    if(missingMedia.some(item=>item.kind==='clip')){setClipUploadError(t('add_property.missing_draft_media','Remove or recover missing clips before continuing.'));return;}
    if (!createdPropertyId || !clips.length || clipCaptureTokens.length !== clips.length) {
      setClipUploadError('Record at least one clip and make sure every clip has a live-capture ticket.');
      return;
    }

    setLoading(true);
    try {
      const clipResult = await propertyService.uploadClips(createdPropertyId, clips, clipCaptureTokens, []);
      if (clipResult?.success === false) throw new Error(clipResult.message || 'Optional clips could not be uploaded.');
      setClipUploadError('');
      toast.success('Optional property clips uploaded.');
      await draft.clear({submitted:true});
    } catch (error) {
      setClipUploadError(error?.response?.data?.message || error?.message || 'Optional clips could not be uploaded. Retake expired clips and retry.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rental-workspace workspace-frame workspace-listing py-5 sm:py-8">
      <div className="workspace-header">
        <h1 className="text-2xl font-bold">{t('add_property.title')}</h1>
        <BackToDashboard />
      </div>

      {!draft.ready && <p role="status" className="card">{t('add_property.loading_draft','Loading saved property draft…')}</p>}
      {draft.ready && !createdPropertyId && <div className="card mb-4 space-y-2"><h2 className="font-semibold">{draft.restored?t('add_property.draft_restored','Unfinished property listing restored'):t('add_property.draft_title','Your property draft')}</h2><p className="text-sm text-gray-600" role="status">{t('add_property.draft_status_'+draft.status,({synced:'Draft saved on device and server.',local:'Draft saved on device. Server sync will retry.',conflict:'Another device changed this draft. Your local copy is preserved. Reopen to review before syncing.','local-error':'Draft storage is unavailable. Do not close the form until you have submitted it.',empty:'Your work will be saved automatically.'})[draft.status]||'Your work will be saved automatically.')}</p><button type="button" disabled={loading} className="btn btn-secondary" onClick={async()=>{if(window.confirm(t('add_property.discard_confirm','Start a new listing? This removes the unfinished draft and its captures.'))&&!await draft.clear())toast.error(t('add_property.discard_failed','Could not remove draft. Check your connection and try again.'));}}>{t('add_property.start_new','Start a new listing')}</button>{missingMedia.length>0&&<div className="rounded bg-amber-50 p-3 text-sm"><p>{t('add_property.missing_draft_media','Some captures are not available on this device. Reopen on the original device to sync them or remove and retake them.')}</p><button type="button" className="btn" onClick={()=>{if(window.confirm(t('add_property.remove_missing_confirm','Remove missing captures? You can retake them.')))setMissingMedia([]);}}>{t('add_property.remove_missing','Remove missing captures')}</button></div>}</div>}
      {draft.ready && draft.restored && !createdPropertyId && <button type="button" className="btn btn-primary mb-4" onClick={draft.continueEditing}>{t('add_property.continue_editing','Continue editing')}</button>}
      {draft.ready && draft.status==='conflict' && <button type="button" className="btn btn-secondary mb-4" disabled={loading} onClick={async()=>{if(window.confirm(t('add_property.replace_local_draft','Use the server copy? This replaces the unfinished copy on this device.'))&&!await draft.useServerCopy())toast.error(t('add_property.load_server_failed','Could not load the server draft.'));}}>{t('add_property.use_server_draft','Use server draft instead')}</button>}
      {draft.ready && step === 1 && (
        <form onSubmit={proceedToVerification} className="card workspace-listing-form" data-tour-id="add-property-form-workflow">
          <p className="workspace-form-note">Title, description, property type, state, LGA, city, area, rent, map coordinates and at least one live photo are required. The full address and clips are optional.</p>
          <input aria-label={t('add_property.form.title')} name="title" value={form.title} onChange={handleChange} className="input" placeholder={t('add_property.form.title')} />
          <textarea aria-label={t('add_property.form.description')} name="description" value={form.description} onChange={handleChange} className="input" rows="4" placeholder={t('add_property.form.description')} />
          {(user?.preferred_state_id || user?.preferred_lga_name) && (
            <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
              {t('dashboardUx.registration_prefill')}
            </div>
          )}
          <div className="workspace-field-pair">
            <select aria-label={t('add_property.form.state')} name="state_id" value={form.state_id} onChange={handleChange} className="input">
              <option value="">{t('add_property.form.state')}</option>
              {locationOptions.map((stateOption) => (
                <option key={stateOption.id} value={stateOption.id}>
                  {stateOption.state_name}
                </option>
              ))}
            </select>
            <select aria-label={t('add_property.form.lga')} name="lga_name" value={form.lga_name} onChange={handleChange} className="input" disabled={!form.state_id}>
              <option value="">{t('add_property.form.lga')}</option>
              {availableLgas.map((lga) => (
                <option key={lga} value={lga}>
                  {lga}
                </option>
              ))}
            </select>
          </div>
          <div className="workspace-field-pair">
            <input aria-label={t('add_property.form.city')} name="city" value={form.city} onChange={handleChange} className="input" placeholder={t('add_property.form.city')} />
            <input aria-label={t('add_property.form.area')} name="area" value={form.area} onChange={handleChange} className="input" placeholder={t('add_property.form.area')} />
          </div>
          <input aria-label={t('add_property.form.full_address')} name="full_address" value={form.full_address} onChange={handleChange} className="input" placeholder="Full address (optional)" maxLength={500} />
          <select aria-label={t('add_property.form.type')} name="property_type" value={form.property_type} onChange={handleChange} className="input"><option value="">{t('add_property.form.type')}</option>{PROPERTY_TYPES.map((type) => <option key={type} value={type}>{t(`property_types.${type}`, type === 'short_let' ? 'Shortlet' : type)}</option>)}</select>
          <div className="workspace-field-pair">
            <input aria-label={t('add_property.form.rent')} type="text" inputMode="decimal" name="rent_amount" value={formatRentInput(form.rent_amount)} onChange={handleChange} className="input" placeholder={t('add_property.form.rent')} />
            <select aria-label={t('add_property.form.payment_frequency')} name="payment_frequency" value={form.payment_frequency} onChange={handleChange} className="input"><option value="yearly">{t('add_property.form.yearly')}</option><option value="monthly">{t('add_property.form.monthly')}</option></select>
          </div>
          {!!rentAmountInWords(form.rent_amount) && <div className="rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="text-xs font-semibold text-slate-600">{t('add_property.amount_in_words', 'Amount in words (English)')}</p><p className="mt-1 text-sm font-medium text-slate-900" aria-live="polite">{rentAmountInWords(form.rent_amount)}</p></div>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <input aria-label={t('add_property.form.bedrooms')} type="number" min="0" name="bedrooms" value={form.bedrooms} onChange={handleChange} className="input" placeholder={t('add_property.form.bedrooms')} />
            <input aria-label={t('add_property.form.bathrooms')} type="number" min="0" name="bathrooms" value={form.bathrooms} onChange={handleChange} className="input" placeholder={t('add_property.form.bathrooms')} />
            <input aria-label={t('add_property.form.parking_spaces')} type="number" min="0" name="parking_spaces" value={form.parking_spaces} onChange={handleChange} className="input" placeholder={t('add_property.form.parking_spaces', 'Parking spaces')} />
          </div>
          <input aria-label={t('add_property.form.amenities')} name="amenities" value={form.amenities} onChange={handleChange} className="input" placeholder={t('add_property.form.amenities')} />
          <PropertyFeaturesForm value={structuredFeatures} onChange={setStructuredFeatures} />
          <div className="space-y-2">
            <label className="text-sm font-medium">{t('add_property.form.location')}</label>
            <MapPicker value={{ lat: form.latitude, lng: form.longitude }} onChange={({ lat, lng }) => setForm((prev) => ({ ...prev, latitude: lat, longitude: lng }))} />
            {form.latitude && form.longitude && <p className="text-xs text-gray-500">{Number(form.latitude).toFixed(5)}, {Number(form.longitude).toFixed(5)}</p>}
          </div>
          {user?.user_type === 'landlord' ? (
            <ListingAssistancePanel
              initialStateId={form.state_id}
              initialLgaName={form.lga_name}
            />
          ) : null}
          <LivePropertyPhotoCapture
            claimCamera={claimCamera}
            photos={images}
            captureTokens={imageCaptureTokens}
            onChange={(nextImages, nextTokens = imageCaptureTokens) => {
              setImages(nextImages);
              setImageCaptureTokens(nextTokens);
            }}
            onTokensChange={setImageCaptureTokens}
            disabled={loading}
          />
          {Number.isFinite(captureDeadline) && <p role="status" className={`text-sm ${captureMinutesLeft <= 5 ? 'text-amber-800' : 'text-slate-600'}`}>{captureMinutesLeft === 0 ? t('add_property.capture_expired', 'Some captures have expired. Retake expired items.') : t('add_property.capture_time_left', 'Oldest capture expires in {{minutes}} minutes.', { minutes: captureMinutesLeft })}{captureMinutesLeft > 0 && captureMinutesLeft <= 5 ? ` ${t('add_property.submit_soon', 'Submit soon.')}` : ''}</p>}
          {images.length >= 8 && <p className="rounded-xl bg-blue-50 p-3 text-sm text-blue-900">All eight photos captured. Record optional clips below or continue to review.</p>}
          <LivePropertyClipCapture
            claimCamera={claimCamera}
            clips={clips}
            captureTokens={clipCaptureTokens}
            onChange={(nextClips, nextTokens = clipCaptureTokens) => {
              setClips(nextClips);
              setClipCaptureTokens(nextTokens);
            }}
            onTokensChange={setClipCaptureTokens}
            disabled={loading}
          />
          <div><label className="mb-1 block text-sm font-medium">{t('add_property.form.video')}</label><input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={(e) => {const file=e.target.files?.[0];if(file?.size>25*1024*1024){toast.error(t('add_property.video_size','Choose a video smaller than 25 MB'));return;}videoDraftId.current=file?createSubmissionKey():null;setVideo(file||null);}} />{video&&<p className="text-sm">{video.name} <button type="button" onClick={()=>{setVideo(null);videoDraftId.current=null;}}>{t('add_property.remove_video','Remove video')}</button></p>}</div>
          <label className="flex items-center space-x-2"><input type="checkbox" name="is_available" checked={form.is_available} onChange={handleChange} /><span>{t('add_property.form.available')}</span></label>
          {validationMessage && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{validationMessage}</p>}
          <button className="btn btn-primary w-full">{t('add_property.continue')}</button>
        </form>
      )}

      {draft.ready && step === 2 && !createdPropertyId && (
        <div className="card space-y-6">
          <div className="space-y-3 text-center">
            <h2 className="workspace-review-title">{t('add_property.verify_title')}</h2>
            <p className="text-sm text-gray-500">{t('add_property.verify_text')}</p>
            {isAgent && (
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-left text-sm text-sky-800">
                ℹ️ {t('dashboardUx.assigned_landlord_notice')}
              </div>
            )}
          </div>

          <div className="rounded-lg bg-amber-50 p-4">
            <p className="text-sm text-amber-800">
              <strong>Tip:</strong> You can add Property Maintenance Assessments after publishing the property.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 space-y-1">
            <p className="font-semibold text-slate-900">Review your listing</p>
            <p>{form.title} — {t(`property_types.${form.property_type}`, form.property_type === 'short_let' ? 'Shortlet' : form.property_type)}</p>
            <p>{form.area}, {form.city}, {form.lga_name}, {form.state}</p>
            <p>₦{Number(form.rent_amount).toLocaleString('en-NG')} / {form.payment_frequency}</p>
            <p>{images.length} live photo(s) · {clips.length} optional clip(s)</p>
          </div>

          {uploadProgress !== null && <p role="status" className="text-center text-sm text-slate-600">{uploadProgress < 100 ? `${t('add_property.uploading_photos', 'Uploading photos…')} ${uploadProgress}%` : t('add_property.saving_listing', 'Photos sent. Saving listing…')}</p>}
          <div className="workspace-review-actions">
            <button type="button" onClick={() => setStep(1)} className="btn w-full">
              {t('add_property.back')}
            </button>
            <button type="button" onClick={submitProperty} disabled={loading} className="btn btn-primary w-full">
              {loading ? t('add_property.submitting') : t('add_property.publish')}
            </button>
          </div>
        </div>
      )}

      {step === 2 && createdPropertyId && (
        <div className="card space-y-6">
          {missingMedia.some(item=>item.kind==='clip') && <div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm"><p>{t('add_property.missing_draft_media','Some captures are not available on this device. Reopen on the original device to sync them or remove and retake them.')}</p><button type="button" className="btn" onClick={()=>{if(window.confirm(t('add_property.remove_missing_confirm','Remove missing captures? You can retake them.')))setMissingMedia([]);}}>{t('add_property.remove_missing','Remove missing captures')}</button></div>}
          <div className="space-y-3 text-center">
            <h2 className="workspace-review-title">{t('add_property.review_submitted')}</h2>
            <p className="text-sm text-gray-500">{t('add_property.review_pending')}</p>
          </div>

          {clipUploadError ? (
            <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
              <p>{clipUploadError}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={retryClipUpload} disabled={loading} className="btn btn-primary disabled:opacity-50">
                  {loading ? 'Uploading…' : 'Retry clip upload'}
                </button>
                <button type="button" onClick={() => setStep(1)} className="btn">
                  Retake or add clips
                </button>
              </div>
            </div>
          ) : null}

          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-center">
            <p className="text-sm text-emerald-800">✅ Property ID: {createdPropertyId}</p>
          </div>

          <DamageReportButton propertyId={createdPropertyId} variant="primary" />

          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => navigate('/my-properties')}
              className="btn w-full"
            >
              Go to My Properties
            </button>
            <button
              type="button"
              onClick={() => navigate(`/properties/${createdPropertyId}`)}
              className="btn btn-primary w-full"
            >
              View Property
            </button>
          </div>
        </div>
      )}


    </div>
  );
};

export default AddProperty;
