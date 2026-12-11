import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FaGavel } from 'react-icons/fa';
import { propertyService } from '../services/propertyService';
import Loader from '../components/common/Loader';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useAuth } from '../hooks/useAuth';
import BackToDashboard from '../components/common/BackToDashboard';
import { useTranslation } from 'react-i18next';
import AppealModal from '../components/common/AppealModal';
import PropertyUpdateEditor from '../components/properties/PropertyUpdateEditor';
import ListingAssistancePanel from '../components/properties/ListingAssistancePanel';
import DamageReportButton from '../components/damage/DamageReportButton';
import FeaturePropertyPanel from '../components/properties/FeaturePropertyPanel';
import { paymentService } from '../services/paymentService';

const MyProperties = () => {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [appealProperty, setAppealProperty] = useState(null);
  const [editingProperty, setEditingProperty] = useState(null);
  const [busyId,setBusyId]=useState(null);
  const [featuredPlan, setFeaturedPlan] = useState(null);
  const actionBusy=useRef(false);
  const callbackHandled = useRef('');
  const focusHandled = useRef('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await propertyService.getMyProperties();
      if (res.success) setItems(res.data);
    } catch {
      toast.error(t('my_properties.load_failed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const focus = url.searchParams.get('focus');
    if (!focus || !items.length || focusHandled.current === focus) return;
    const property = items.find(item => String(item.id) === String(focus));
    if (!property) return;
    focusHandled.current = focus;
    const shouldFix = property.status === 'rejected' && property.is_verified !== true;
    url.searchParams.delete('focus');
    url.searchParams.delete('action');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    if (shouldFix) setEditingProperty(property);
  }, [items]);

  useEffect(() => {
    let active = true;
    paymentService.getListingPlans()
      .then((response) => {
        if (!active) return;
        const plans = Array.isArray(response?.data) ? response.data : [];
        setFeaturedPlan(plans.find((plan) => plan.id === 'featured_listing_30') || null);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const reference = url.searchParams.get('listing_reference');
    if (!reference || callbackHandled.current === reference) return;
    callbackHandled.current = reference;

    paymentService.verifyListingPayment(reference)
      .then((response) => {
        toast.success(response?.message || 'Featured payment confirmed');
        url.searchParams.delete('listing_reference');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
        load();
      })
      .catch((error) => {
        toast.error(error.response?.data?.message || 'Could not confirm the featured payment');
      });
  }, [load]);

  const changeAvailability=async(property,unlist=false)=>{
    if(actionBusy.current)return;
    if(unlist&&!window.confirm(t('my_properties.unlist_confirm','Unlist this property? It will remain in My Properties but will no longer appear in public searches or tenants’ saved lists.')))return;
    actionBusy.current=true;setBusyId(property.id);
    try{
      const response=unlist?await propertyService.unlistProperty(property.id):await propertyService.toggleAvailability(property.id,!property.is_available);
      if(!response?.success||typeof response.data?.is_available!=='boolean')throw new Error(response?.message||'Could not update availability');
      setItems(current=>current.map(item=>item.id===property.id?{...item,is_available:response.data.is_available}:item));
      toast.success(unlist?t('my_properties.unlisted','Property unlisted'):response.data.is_available?t('my_properties.activated','Property is now available'):t('my_properties.paused','Property marked unavailable'));
    }catch(error){toast.error(error.response?.data?.message||error.message||t('my_properties.action_failed','Could not update the property'));}
    finally{actionBusy.current=false;setBusyId(null);}
  };

  if (loading) return <Loader />;

  const isAgent = user?.user_type === 'agent';

  return (
    <div className="container mx-auto px-4 py-8" data-tour-id="my-properties-workflow">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <h1 className="text-2xl font-bold">
          {isAgent ? t('my_properties.managed_title') : t('my_properties.title')}
        </h1>
        <div className="flex flex-col gap-2 sm:flex-row">
          <BackToDashboard />
          <Link to="/add-property" className="btn btn-primary">{t('my_properties.add_property')}</Link>
        </div>
      </div>

      {user?.user_type === 'landlord' ? (
        <div className="mb-6">
          <ListingAssistancePanel properties={items} showPropertyPicker />
        </div>
      ) : null}

      <div className="space-y-4">
        {items.map(p => {
          const isRejected = p.status === 'rejected';
          return (
            <div key={p.id} className="card flex flex-wrap justify-between items-center gap-3">
              <div>
                <div className="font-semibold">{p.title}</div>
                <div className="text-sm text-gray-600">{p.city}, {p.state_name}</div>
                {(p.tour_status || p.video_url) && <p className="mt-1 text-xs text-slate-600" role="status">{p.tour_status === 'failed' ? t('my_properties.tour_failed', 'Property video needs attention') : ['pending', 'processing'].includes(p.tour_status) ? t('my_properties.tour_preparing', 'Property video is being prepared') : p.video_url ? t('my_properties.tour_ready', 'Property video ready') : t('my_properties.tour_preparing', 'Property video is being prepared')}</p>}
                {isRejected && p.rejection_reason && (
                  <p className="mt-1 text-xs text-red-600">{t('appeal.reason_label')} {p.rejection_reason}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button onClick={() => setEditingProperty(p)} className="rounded-xl border border-blue-200 px-4 py-3 text-blue-900">{isRejected ? t('property_updates.fix_resubmit', {defaultValue:'Fix and resubmit'}) : t('property_updates.title', {defaultValue:'Update property details'})}</button>
                {p.update_request_status && <span className="text-sm text-amber-800">{t('property_updates.'+p.update_request_status,{defaultValue:p.update_request_status})}</span>}
                <span className={`text-sm capitalize ${isRejected ? 'text-red-600 font-medium' : ''}`}>
                  {isRejected
                    ? t('verification_status.rejected_title')
                    : p.is_verified
                      ? (p.is_available ? t('my_properties.available') : t('my_properties.unavailable'))
                      : t('my_properties.pending_verification')}
                </span>
                {isRejected && (
                  <button
                    onClick={() => setAppealProperty(p)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-50"
                  >
                    <FaGavel size={11} /> {t('appeal.submit')}
                  </button>
                )}
              </div>
              {user?.user_type === 'landlord' ? (
                <div className="w-full border-t border-slate-200 pt-3">
                  <FeaturePropertyPanel property={p} plan={featuredPlan} onUpdated={load} />
                </div>
              ) : null}
              <div className="flex w-full flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                <button type="button" disabled={busyId!==null||!p.is_verified} onClick={()=>changeAvailability(p)} className="btn btn-secondary disabled:opacity-50">{p.is_available?t('my_properties.pause','Pause'):t('my_properties.activate','Activate')}</button>
                <DamageReportButton propertyId={p.id} variant="secondary" onReportSaved={load} />
                <button type="button" disabled={busyId!==null} onClick={()=>changeAvailability(p,true)} className="rounded-xl border border-red-200 px-4 py-3 text-sm font-semibold text-red-700 disabled:opacity-50">{t('my_properties.unlist','Unlist')}</button>
              </div>
            </div>
          );
        })}
        {items.length === 0 && (
          <div className="card text-center py-10 text-gray-500">
            {isAgent
              ? t('my_properties.empty_agent')
              : t('my_properties.empty')}
          </div>
        )}
      </div>

      {editingProperty && <PropertyUpdateEditor property={editingProperty} onClose={() => {setEditingProperty(null);load();}} />}
      {appealProperty && (
        <AppealModal
          appealType="property"
          targetId={appealProperty.id}
          onClose={() => setAppealProperty(null)}
          onSuccess={() => load()}
        />
      )}
    </div>
  );
};

export default MyProperties;
