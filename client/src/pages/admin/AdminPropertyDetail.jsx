import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import api from "../../services/api";
import Loader from "../../components/common/Loader";
import PropertyUpdateReview from "../../components/admin/PropertyUpdateReview";

const AdminPropertyDetail = () => {

  const { id } = useParams();
  const navigate = useNavigate();

  const [property, setProperty] = useState(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [tourRebuilding, setTourRebuilding] = useState(false);
  const [actionDialog, setActionDialog] = useState({
    open: false,
    action: "",
    title: "",
    reason: "",
    error: "",
  });
  const tourPollInFlight = useRef(false);

  const loadProperty = useCallback(async ({ silent = false } = {}) => {

    if (!silent) setLoading(true);

    try {

      const res = await api.get(`/admin/properties/${id}`);

      if (res.data?.success) {
        setProperty(res.data.data);
      }

    } catch (err) {
      console.error("Failed to load property", err);
    } finally {
      if (!silent) setLoading(false);
    }

  }, [id]);

  useEffect(() => {
    loadProperty();
  }, [loadProperty]);

  const tourStatus = property?.tour_job?.status;

  useEffect(() => {
    if (tourStatus !== "pending" && tourStatus !== "processing") {
      return undefined;
    }

    const timer = setInterval(async () => {
      if (tourPollInFlight.current) return;
      tourPollInFlight.current = true;
      try {
        await loadProperty({ silent: true });
      } finally {
        tourPollInFlight.current = false;
      }
    }, 5000);

    return () => clearInterval(timer);
  }, [loadProperty, tourStatus]);


  const openActionDialog = (action) => {
    const labels = {
      approve: "Approve Property",
      reject: "Reject Property",
      unlist: "Unlist Property",
      relist: "Relist Property",
      feature: "Feature Property",
      unfeature: "Unfeature Property",
    };
    setActionDialog({
      open: true,
      action,
      title: labels[action] || "Update Property",
      reason: "",
      error: "",
    });
  };

  const closeActionDialog = () => {
    setActionDialog({
      open: false,
      action: "",
      title: "",
      reason: "",
      error: "",
    });
  };

  const submitPropertyAction = async () => {
    const reason = actionDialog.reason.trim();
    if (!reason) {
      setActionDialog((prev) => ({ ...prev, error: "A reason is required" }));
      return;
    }

    setWorking(true);

    try {
      await api.patch(`/admin/properties/${id}/${actionDialog.action}`, { reason });
      closeActionDialog();
      await loadProperty();
    } catch (err) {
      setActionDialog((prev) => ({
        ...prev,
        error: err.response?.data?.message || "Action failed",
      }));
    } finally {
      setWorking(false);
    }
  };

  const rebuildTour = async () => {
    setTourRebuilding(true);
    try {
      await api.post(`/admin/properties/${id}/rebuild-tour`);
      toast.success("Tour rebuild queued. This page will update when the video is ready.");
      await loadProperty({ silent: true });
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not queue the tour rebuild");
    } finally {
      setTourRebuilding(false);
    }
  };

  const formatOperationLabel = (eventType) =>
    String(eventType || "updated").replace(/^property_/, "").replace(/_/g, " ");


  if (loading) return <Loader fullScreen />;

  if (!property) {
    return (
      <div className="bg-white border border-soft rounded-xl2 shadow-card p-6">
        Property not found
      </div>
    );
  }

  const isActive = Boolean(property.is_available);
  const pending = !property.is_verified && property.status === "pending" && !property.deleted_at;
  const clips = Array.isArray(property.clips) ? property.clips : [];
  const tourMessage =
    tourStatus === "pending" || tourStatus === "processing"
      ? "The automatic tour video is still being prepared. This page updates automatically."
      : tourStatus === "failed"
        ? "The automatic tour video could not be generated."
        : "No automatic tour video has been generated yet.";
  const tourVideoSrc = property.video_url
    ? tourStatus === "done" && property.tour_job?.updated_at
      ? `${property.video_url}${property.video_url.includes("?") ? "&" : "?"}v=${encodeURIComponent(property.tour_job.updated_at)}`
      : property.video_url
    : "";

  return (

    <div className="max-w-4xl mx-auto space-y-6 animate-fadeIn">

      {/* BACK BUTTON */}

      <button
        onClick={() => navigate(-1)}
        className="text-sm text-gray-600 hover:text-gray-900"
      >
        ← Back
      </button>


      <PropertyUpdateReview propertyId={id} onReviewed={loadProperty} />
      {/* PROPERTY HEADER */}

      <div className="bg-white border border-soft rounded-xl2 shadow-card p-6">

        <div className="flex flex-col md:flex-row md:justify-between md:items-start gap-4">

          <div className="text-center md:text-left">

            <h2 className="text-2xl font-semibold">
              {property.title}
            </h2>

            <span
              className={`inline-block mt-2 px-2 py-1 text-xs rounded-full
                ${
                  isActive
                    ? "bg-green-100 text-green-700"
                    : "bg-red-100 text-red-700"
                }
              `}
            >
              {pending ? "Pending review" : property.status === "rejected" ? "Rejected" : isActive ? "available" : "unlisted"}
            </span>

            {property.featured && (
              <span className="inline-block mt-2 ml-2 px-2 py-1 text-xs rounded-full bg-amber-100 text-amber-700">
                featured
              </span>
            )}

          </div>


          {/* ADMIN ACTIONS */}

          <div className="flex flex-wrap gap-2">
            {pending && <><button className="btn btn-primary" disabled={working} onClick={() => openActionDialog("approve")}>Approve property</button><button className="btn btn-danger" disabled={working} onClick={() => openActionDialog("reject")}>Reject property</button></>}

            {isActive ? (

              <button
                onClick={() => openActionDialog("unlist")}
                disabled={working}
                className="px-3 py-2 text-sm rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
              >
                Unlist Property
              </button>

            ) : (

              <button
                onClick={() => openActionDialog("relist")}
                disabled={working}
                className="px-3 py-2 text-sm rounded-lg bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
              >
                Relist Property
              </button>

            )}

            <button
              onClick={() => openActionDialog(property.featured ? "unfeature" : "feature")}
              disabled={working}
              className={`px-3 py-2 text-sm rounded-lg disabled:opacity-50 ${
                property.featured
                  ? "bg-amber-100 text-amber-800 hover:bg-amber-200"
                  : "bg-amber-600 text-white hover:bg-amber-700"
              }`}
            >
              {property.featured ? "Unfeature" : "Feature Property"}
            </button>

          </div>

        </div>

      </div>


      {/* PROPERTY DETAILS */}

    <div className="bg-white border border-soft rounded-xl2 shadow-card p-6">

  <h3 className="text-lg font-semibold mb-4 text-center">
    Property Information
  </h3>

  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">

    <div>
      <span className="text-gray-500">Owner</span>
      <p className="font-medium">{property.landlord_name}</p>
    </div>

    <div>
      <span className="text-gray-500">Email</span>
      <p className="font-medium">{property.landlord_email}</p>
    </div>

    <div>
      <span className="text-gray-500">City</span>
      <p className="font-medium">{property.city}</p>
    </div>

    <div>
      <span className="text-gray-500">State</span>
      <p className="font-medium">{property.state}</p>
    </div>

    <div>
      <span className="text-gray-500">Rent</span>
      <p className="font-medium">
        ₦{Number(property.rent_amount || 0).toLocaleString()}
      </p>
    </div>

    <div>
      <span className="text-gray-500">Featured</span>
      <p className="font-medium">{property.featured ? "Yes" : "No"}</p>
    </div>

    <div>
      <span className="text-gray-500">Created</span>
      <p className="font-medium">
        {new Date(property.created_at).toLocaleString()}
      </p>
    </div>

  </div>

</div>


      <div className="bg-white border border-soft rounded-xl2 shadow-card p-6 space-y-3">
        <h3 className="text-lg font-semibold text-center">Property evidence</h3>
        <p className="text-sm">Address: {property.full_address || property.area || "Not provided"}</p>
        <p className="text-sm">Amenities: {Array.isArray(property.amenities) ? property.amenities.join(", ") : "Not provided"}</p>
        <p className="text-sm">Coordinates: {property.latitude ?? "—"}, {property.longitude ?? "—"}</p>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {(property.photos || []).map((photo, index) => <a key={index} href={photo.photo_url} target="_blank" rel="noreferrer"><img loading="lazy" decoding="async" className="w-full h-32 object-cover rounded-lg" src={photo.photo_url} alt={`Property photo ${index + 1}`} /></a>)}
        </div>
        {property.video_url ? (
          <>
            <video key={tourVideoSrc} controls preload="metadata" playsInline src={tourVideoSrc} className="w-full rounded-lg" />
            {(tourStatus === "pending" || tourStatus === "processing") && (
              <p className="text-xs text-amber-700">A new tour is being prepared. This video will update automatically.</p>
            )}
            {tourStatus === "failed" && property.tour_job?.last_error && (
              <p className="text-xs text-amber-700">Latest rebuild failed: {property.tour_job.last_error}</p>
            )}
          </>
        ) : (
          <div className="rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <p>{tourMessage}{clips.length ? " Captured clips are shown below." : ""}</p>
            {tourStatus === "failed" && property.tour_job?.last_error && (
              <p className="mt-1 text-xs text-amber-700">{property.tour_job.last_error}</p>
            )}
          </div>
        )}
        {clips.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">Captured clips</h4>
            <p className="text-xs text-gray-500">These live clips are used to build the automatic tour video.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {clips.map((clip, index) => (
                <video
                  key={clip.id || index}
                  controls
                  preload="metadata"
                  playsInline
                  src={clip.clip_url}
                  className="w-full rounded-lg"
                />
              ))}
            </div>
          </div>
        )}
        {!property.video_url && clips.length === 0 && (
          <p className="text-sm text-gray-500">No captured clips have been attached to this property.</p>
        )}
        <section className="space-y-2 rounded-lg border border-slate-200 p-3">
          <h4 className="font-semibold">Public marketing video</h4>
          {property.marketing_video?.preview_url ? <>
            <video controls playsInline preload="none" className="w-full rounded-lg" src={property.marketing_video.preview_url} />
            <p className="text-sm text-slate-600">{property.marketing_video.reviewed_at?'Approved for public sharing when the listing is available.':'Watch the entire clip. Confirm it has no exact address, private phone/email, faces or other identifying information before publishing.'}</p>
            <button type="button" className="btn btn-secondary" disabled={working} onClick={async()=>{const approved=!property.marketing_video.reviewed_at;if(approved&&!window.confirm('I reviewed the entire video and confirmed it contains no private contact, exact address or identifying details.'))return;setWorking(true);try{await api.patch('/admin/properties/'+id+'/marketing-review',{asset_public_id:property.marketing_video.asset_public_id,approved});toast.success(approved?'Marketing video approved':'Marketing sharing withdrawn');await loadProperty({silent:true});}catch(err){toast.error(err.response?.data?.message||'Unable to save review');}finally{setWorking(false);}}}>{property.marketing_video.reviewed_at?'Withdraw public video':'Approve marketing video'}</button>
          </> : <p className="text-sm text-slate-600">No marketing copy yet. Rebuild the automatic tour to prepare one.</p>}
        </section>
        <button
          type="button"
          onClick={rebuildTour}
          disabled={tourRebuilding}
          className="px-3 py-2 text-sm rounded-lg bg-slate-800 text-white hover:bg-slate-900 disabled:opacity-50"
        >
          {tourRebuilding ? "Queueing..." : "Rebuild tour video"}
        </button>
      </div>
{/* DESCRIPTION */}

{property.description && (

  <div className="bg-white border border-soft rounded-xl2 shadow-card p-6">

    <h3 className="text-lg font-semibold mb-3 text-center">
      Description
    </h3>

    <p className="text-gray-700 text-sm leading-relaxed">
      {property.description}
    </p>

  </div>

)}

      <div className="bg-white border border-soft rounded-xl2 shadow-card p-6">
        <h3 className="text-lg font-semibold mb-4 text-center">
          Governance History
        </h3>

        {Array.isArray(property.operations) && property.operations.length > 0 ? (
          <div className="space-y-3">
            {property.operations.map((operation) => (
              <div
                key={operation.id}
                className="rounded-lg border border-gray-100 bg-gray-50 px-4 py-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold capitalize text-gray-800">
                    {formatOperationLabel(operation.event_type)}
                  </span>
                  <span className="text-xs text-gray-500">
                    {new Date(operation.created_at).toLocaleString()}
                  </span>
                </div>
                <p className="mt-1 text-gray-600">
                  {operation.note || "No note recorded"}
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  By {operation.actor_name || "Admin"}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-center text-sm text-gray-500">
            No property governance actions recorded yet.
          </p>
        )}
      </div>

      {actionDialog.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-xl2 bg-white p-6 shadow-xl">
            <div className="mb-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-primary-600">
                Property governance
              </p>
              <h3 className="mt-1 text-lg font-semibold text-gray-900">
                {actionDialog.title}
              </h3>
              <p className="mt-2 text-sm text-gray-600">
                This action affects the marketplace visibility of {property.title}.
              </p>
            </div>

            <label className="text-sm font-medium text-gray-700">
              Reason
              <textarea
                value={actionDialog.reason}
                onChange={(event) =>
                  setActionDialog((prev) => ({
                    ...prev,
                    reason: event.target.value,
                    error: "",
                  }))
                }
                className="input mt-1 min-h-[120px]"
                placeholder="Explain why this property action is being taken"
              />
            </label>

            {actionDialog.error && (
              <p className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
                {actionDialog.error}
              </p>
            )}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeActionDialog}
                disabled={working}
                className="btn btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submitPropertyAction}
                disabled={working}
                className={
                  ["unlist", "reject"].includes(actionDialog.action)
                    ? "btn btn-danger"
                    : "btn btn-primary"
                }
              >
                {working ? "Saving..." : actionDialog.title}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>

  );
};

export default AdminPropertyDetail;
