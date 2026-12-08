import React, { useMemo, useState } from 'react';
import { FaBolt, FaStar, FaTimes, FaUniversity } from 'react-icons/fa';
import { toast } from 'react-toastify';
import BankTransferCheckout from '../BankTransferCheckout';
import { paymentService } from '../../services/paymentService';

const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

const FeaturePropertyPanel = ({ property, plan, onUpdated }) => {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState('paystack');
  const [starting, setStarting] = useState(false);
  const [transfer, setTransfer] = useState(null);

  const active = useMemo(() => {
    if (property.featured_active === true) return true;
    if (!property.featured) return false;
    return !property.featured_until || new Date(property.featured_until) > new Date();
  }, [property.featured, property.featured_active, property.featured_until]);

  const price = Number(plan?.price || 10000);
  const days = Number(plan?.duration_days || 30);
  const planId = plan?.id || 'featured_listing_30';
  const featuredUntil = formatDate(property.featured_until);

  const close = () => {
    if (starting) return;
    setOpen(false);
    setTransfer(null);
  };

  const start = async () => {
    setStarting(true);
    try {
      const response = await paymentService.initializeListingPayment(planId, property.id, method);
      if (!response?.success) {
        throw new Error(response?.message || 'Could not start the featured payment');
      }

      if (method === 'paystack') {
        const url = response.data?.authorization_url;
        if (!url) throw new Error('Paystack did not return a payment link');
        window.location.assign(url);
        return;
      }

      setTransfer(response.data);
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || 'Could not start the featured payment');
    } finally {
      setStarting(false);
    }
  };

  return (
    <>
      <div className="w-full rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <FaStar className="mt-1 text-amber-500" />
            <div>
              <p className="text-sm font-semibold text-amber-950">
                {active ? 'Featured placement is active' : 'Make this property stand out'}
              </p>
              <p className="mt-1 text-xs text-amber-800">
                {active
                  ? `Shown above normal listings${featuredUntil ? ` until ${featuredUntil}` : ''}. Extending adds another ${days} days from the later date.`
                  : `Pay ₦${price.toLocaleString()} for ${days} days. Payment is confirmed by the server before the badge appears.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(true)}
            disabled={!property.is_verified || !property.is_available}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FaBolt />
            {active ? 'Extend featured placement' : `Feature for ₦${price.toLocaleString()}`}
          </button>
        </div>
        {(!property.is_verified || !property.is_available) && (
          <p className="mt-2 text-xs text-amber-800">
            Only verified and available properties can be featured.
          </p>
        )}
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 px-4 py-8">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-gray-900">
                  {transfer ? 'Bank transfer details' : 'Feature this property'}
                </h2>
                <p className="mt-1 text-sm text-gray-600">{property.title}</p>
              </div>
              <button type="button" onClick={close} className="rounded-full p-2 text-gray-500 hover:bg-gray-100" aria-label="Close">
                <FaTimes />
              </button>
            </div>

            {!transfer ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <p className="text-2xl font-bold">₦{price.toLocaleString()}</p>
                  <p>{days} days of featured placement. Your normal listing expiry does not change.</p>
                  {active && featuredUntil ? (
                    <p className="mt-1 text-xs">Current featured placement ends {featuredUntil}. This purchase extends it.</p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-semibold text-gray-800">How do you want to pay?</p>
                  <button
                    type="button"
                    onClick={() => setMethod('paystack')}
                    className={`flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left ${method === 'paystack' ? 'border-teal-500 bg-teal-50 ring-2 ring-teal-200' : 'border-gray-200'}`}
                  >
                    <FaBolt className="mt-1 text-teal-600" />
                    <span>
                      <span className="block text-sm font-semibold text-gray-900">Pay now with Paystack</span>
                      <span className="block text-xs text-gray-600">The featured badge appears as soon as the payment is confirmed.</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMethod('bank_transfer')}
                    className={`flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left ${method === 'bank_transfer' ? 'border-teal-500 bg-teal-50 ring-2 ring-teal-200' : 'border-gray-200'}`}
                  >
                    <FaUniversity className="mt-1 text-teal-600" />
                    <span>
                      <span className="block text-sm font-semibold text-gray-900">Bank transfer</span>
                      <span className="block text-xs text-gray-600">Upload proof after paying. A super admin approves it before the badge appears.</span>
                    </span>
                  </button>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <button type="button" onClick={close} className="btn w-full sm:flex-1" disabled={starting}>Cancel</button>
                  <button type="button" onClick={start} disabled={starting} className="btn btn-primary w-full sm:flex-1">
                    {starting ? 'Starting…' : method === 'paystack' ? 'Continue to Paystack' : 'Show bank account'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5">
                <div className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  Your bank transfer must be confirmed by a super admin. The featured badge will appear after approval.
                </div>
                <BankTransferCheckout
                  amount={transfer.amount}
                  reference={transfer.reference}
                  accounts={transfer.accounts}
                  endpoint="/bank-transfer/listing/proof"
                  submitLabel="I have paid — submit proof"
                  onCancel={() => setTransfer(null)}
                  onSubmitted={() => {
                    setOpen(false);
                    setTransfer(null);
                    if (onUpdated) onUpdated();
                  }}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default FeaturePropertyPanel;
