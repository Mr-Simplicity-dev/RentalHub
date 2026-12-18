import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { propertyService } from '../../services/propertyService';
import BankTransferCheckout from '../BankTransferCheckout';

const ListingAssistancePanel = ({
  initialStateId = '',
  initialLgaName = '',
  properties = [],
  showPropertyPicker = false,
}) => {
  const [locationOptions, setLocationOptions] = useState([]);
  const [status, setStatus] = useState({
    assignments: [],
    requests: [],
    agent_access_paid: false,
    agent_access_fee: { amount: 5000, currency: 'NGN' },
  });
  const [stateId, setStateId] = useState(String(initialStateId || ''));
  const [lgaName, setLgaName] = useState(initialLgaName || '');
  const [propertyId, setPropertyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('paystack');
  const [paymentConsent, setPaymentConsent] = useState(false);
  const [bankCheckout, setBankCheckout] = useState(null);

  const refreshStatus = async () => {
    try {
      const response = await api.get('/listing-assistance/requests/mine');
      if (response.data?.success && response.data.data) setStatus(response.data.data);
      setError('');
    } catch (statusError) {
      setError(statusError.response?.data?.message || 'Could not refresh assistance status.');
    }
  };

  useEffect(() => {
    if (initialStateId) setStateId(String(initialStateId));
    if (initialLgaName) setLgaName(initialLgaName);
  }, [initialStateId, initialLgaName]);

  useEffect(() => {
    let active = true;
    Promise.all([
      propertyService.getLocationOptions(),
      api.get('/listing-assistance/requests/mine'),
    ]).then(([locationsResponse, statusResponse]) => {
      if (!active) return;
      if (!locationsResponse?.success || !Array.isArray(locationsResponse.data)) {
        throw new Error('Could not load canonical property locations.');
      }
      setLocationOptions(locationsResponse.data);
      setStatus(statusResponse.data?.data || {
        assignments: [],
        requests: [],
        agent_access_paid: false,
        agent_access_fee: { amount: 5000, currency: 'NGN' },
      });
      setError('');
    }).catch((loadError) => {
      if (!active) return;
      setError(loadError.response?.data?.message || loadError.message || 'Could not load listing-assistance status.');
    }).finally(() => {
      if (active) setLoading(false);
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const reference = new URLSearchParams(window.location.search).get('listing_assistance_reference');
    if (!reference) return undefined;
    let active = true;
    api.get(`/listing-assistance/requests/payment/verify/${encodeURIComponent(reference)}`)
      .then(() => {
        if (active) return api.get('/listing-assistance/requests/mine');
      })
      .then((response) => {
        if (active && response?.data?.data) setStatus(response.data.data);
      })
      .catch((paymentError) => {
        if (active) setError(paymentError.response?.data?.message || 'Payment is not confirmed yet. Refresh your request status later.');
      });
    return () => { active = false; };
  }, []);

  const selectedState = useMemo(
    () => locationOptions.find((option) => String(option.id) === String(stateId)),
    [locationOptions, stateId]
  );
  const lgas = selectedState?.lgas || [];
  const pendingRequest = status.requests.find((request) =>
    request.status === 'awaiting_assignment' &&
    String(request.state_id) === String(stateId) &&
    request.lga_name.toLowerCase() === lgaName.toLowerCase() &&
    String(request.property_id || '') === propertyId
  );
  const awaitingPaymentRequest = status.requests.find((request) =>
    request.status === 'awaiting_payment' &&
    String(request.state_id) === String(stateId) &&
    String(request.lga_name || '').toLowerCase() === String(lgaName).toLowerCase() &&
    String(request.property_id || '') === propertyId
  );

  const handlePropertyChange = (nextPropertyId) => {
    setPropertyId(nextPropertyId);
    const property = properties.find((item) => String(item.id) === nextPropertyId);
    if (!property) return;
    setStateId(String(property.state_id || ''));
    setLgaName(property.lga_name || '');
  };

  const submitRequest = async (event) => {
    event.preventDefault();
    if (!stateId || !lgaName) {
      setError('Choose a State and LGA before requesting assistance.');
      return;
    }
    if (!status.agent_access_paid && !awaitingPaymentRequest && !paymentConsent) {
      setError('Confirm that you agree to pay the current agent fee before continuing.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const response = await api.post('/listing-assistance/requests', {
        stateId: Number(stateId),
        lgaName,
        ...(propertyId ? { propertyId: Number(propertyId) } : {}),
        ...(!status.agent_access_paid ? { paymentMethod } : {}),
        paymentConsent,
        consentedAmount: Number(status.agent_access_fee?.amount),
      });
      const savedRequest = response.data?.data?.request;
      if (savedRequest) {
        setStatus((current) => ({
          ...current,
          requests: [
            savedRequest,
            ...current.requests.filter((request) => request.id !== savedRequest.id),
          ],
        }));
      }
      if (response.data?.data?.payment_required) {
        const payment = response.data.data.payment;
        if (payment.payment_method === 'paystack') {
          window.location.assign(payment.authorization_url);
          return;
        }
        setBankCheckout({ amount: payment.amount, reference: payment.reference });
      } else {
        toast.success(response.data?.message || 'Your request is waiting for assignment.');
      }
    } catch (requestError) {
      const currentFee = requestError.response?.data?.data?.agent_access_fee;
      if (currentFee) {
        setStatus((current) => ({ ...current, agent_access_fee: currentFee }));
        setPaymentConsent(false);
      }
      const pending = requestError.response?.data?.data?.pending_request;
      if (pending) {
        setStateId(String(pending.state_id));
        setLgaName(pending.lga_name);
        setPropertyId(String(pending.property_id || ''));
        refreshStatus();
      }
      setError(requestError.response?.data?.message || 'Could not submit the request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-sky-200 bg-sky-50 p-5" aria-labelledby="listing-assistance-title">
      <div>
        <h2 id="listing-assistance-title" className="text-lg font-semibold text-sky-950">
          Request Amana RentalHub listing assistance
        </h2>
        <p className="mt-1 text-sm text-sky-800">
          Landlords who paid for agent access during sign-up will not be charged again. Other landlords must pay the current fee before their request is sent for assignment.
        </p>
      </div>

      {!status.agent_access_paid ? (
        <div className="rounded-xl border border-sky-200 bg-white p-3">
          <p className="font-semibold text-sky-950">
            Current fee: ₦{Number(status.agent_access_fee?.amount || 0).toLocaleString()}
          </p>
          <p className="mt-1 text-sm text-gray-600">Choose a payment method. We will send the request to staff only after payment is confirmed.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            {['paystack', 'bank_transfer'].map((method) => (
              <label key={method} className="inline-flex items-center gap-2 text-sm text-gray-800">
                <input
                  type="radio"
                  name="listing-assistance-payment"
                  value={method}
                  checked={paymentMethod === method}
                  onChange={() => setPaymentMethod(method)}
                />
                {method === 'paystack' ? 'Paystack' : 'Bank transfer'}
              </label>
            ))}
          </div>
          <label className="mt-3 flex items-start gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={paymentConsent}
              onChange={(event) => setPaymentConsent(event.target.checked)}
            />
            I agree to pay ₦{Number(status.agent_access_fee?.amount || 0).toLocaleString()} for agent access.
          </label>
        </div>
      ) : (
        <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
          Your sign-up agent-access payment is already recorded; no second charge is needed.
        </p>
      )}

      {status.assignments.length ? (
        <div className="rounded-xl border border-emerald-200 bg-white p-3 text-sm text-emerald-900">
          <p className="font-semibold">You already have an assigned property agent.</p>
          <p className="mt-1">
            {status.assignments.map((assignment) => assignment.agent_name).filter(Boolean).join(', ')}
            {' '}can help manage your properties.
          </p>
        </div>
      ) : null}

      {status.requests.map((request) => (
        <div key={request.id} className="rounded-xl border border-gray-200 bg-white p-3 text-sm">
          <p className="font-medium">{request.property_title || 'Listing assistance'} · {request.lga_name}, {request.state_name}</p>
          <p className="mt-1 text-gray-600">
            {request.status === 'awaiting_payment'
              ? request.transfer_status === 'awaiting_approval'
                ? 'Your bank-transfer proof is awaiting review.'
                : request.transfer_status === 'rejected'
                  ? `Transfer proof was rejected. ${request.transfer_review_note || 'Retry with a clear receipt.'}`
                  : request.recorded_payment_method === 'bank_transfer'
                    ? 'Complete your bank transfer and submit the transfer proof.'
                    : 'Complete Paystack checkout, then refresh this status.'
              : request.status === 'awaiting_assignment'
                ? 'Saved and awaiting agent assignment.'
                : request.status === 'assigned' ? 'Agent assigned.' : 'Request cancelled.'}
          </p>
        </div>
      ))}

      <form className="grid gap-3 sm:grid-cols-2" onSubmit={submitRequest}>
        {showPropertyPicker && properties.length ? (
          <label className="text-sm font-medium text-gray-700 sm:col-span-2">
            Property (optional)
            <select
              value={propertyId}
              onChange={(event) => handlePropertyChange(event.target.value)}
              className="input mt-1"
            >
              <option value="">Request help with a new listing</option>
              {properties.map((property) => (
                <option key={property.id} value={property.id}>{property.title || `Property ${property.id}`}</option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="text-sm font-medium text-gray-700">
          State
          <select
            value={stateId}
            onChange={(event) => {
              setStateId(event.target.value);
              setLgaName('');
              setPropertyId('');
            }}
            className="input mt-1"
            disabled={loading || Boolean(status.assignments.length)}
          >
            <option value="">Select State</option>
            {locationOptions.map((option) => (
              <option key={option.id} value={option.id}>{option.state_name}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-gray-700">
          LGA
          <select
            value={lgaName}
            onChange={(event) => {
              setLgaName(event.target.value);
              setPropertyId('');
            }}
            className="input mt-1"
            disabled={!stateId || Boolean(status.assignments.length)}
          >
            <option value="">Select LGA</option>
            {lgas.map((lga) => <option key={lga} value={lga}>{lga}</option>)}
          </select>
        </label>
        {error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{error}</p> : null}
        {pendingRequest ? (
          <p className="text-sm text-amber-800 sm:col-span-2">A matching request is already saved and awaiting assignment.</p>
        ) : null}
        <button
          type="submit"
          disabled={loading || submitting || Boolean(status.assignments.length) || Boolean(pendingRequest) || awaitingPaymentRequest?.transfer_status === 'awaiting_approval' || (!status.agent_access_paid && !awaitingPaymentRequest && !paymentConsent)}
          className="btn btn-primary sm:col-span-2 disabled:opacity-50"
        >
          {submitting
            ? 'Submitting…'
            : awaitingPaymentRequest?.transfer_status === 'awaiting_approval'
              ? 'Transfer proof awaiting review'
              : awaitingPaymentRequest
                ? 'Continue with existing payment'
              : status.agent_access_paid
                ? 'Request listing assistance'
                : `Pay ₦${Number(status.agent_access_fee?.amount || 0).toLocaleString()} and request assistance`}
        </button>
        {awaitingPaymentRequest ? (
          <button type="button" onClick={refreshStatus} disabled={loading} className="btn sm:col-span-2">
            Refresh payment status
          </button>
        ) : null}
      </form>
      {bankCheckout ? (
        <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Bank transfer checkout">
          <div className="w-full max-w-2xl rounded-xl bg-white p-5 shadow-xl">
            <BankTransferCheckout
              amount={bankCheckout.amount}
              reference={bankCheckout.reference}
              endpoint="/bank-transfer/agent-access/proof"
              submitLabel="I have paid — submit transfer proof"
              onSubmitted={() => {
                setBankCheckout(null);
                refreshStatus();
                toast.success('Transfer proof submitted for review.');
              }}
              onCancel={() => setBankCheckout(null)}
            />
          </div>
        </div>
      ) : null}
    </section>
  );
};

export default ListingAssistancePanel;
