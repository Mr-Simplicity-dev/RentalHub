const axios = require('../config/utils/ssrfGuard');
const db = require('../config/middleware/database');
const { getFrontendUrl } = require('../config/utils/frontendUrl');
const { amountMatchesStoredPayment } = require('../config/utils/paystackWebhookSecurity');
const { createNotification } = require('../config/utils/notificationService');
const { createListingAssistanceService } = require('../services/listingAssistanceService');

const service = createListingAssistanceService({ db, notify: createNotification });
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;
const PAYSTACK_BASE_URL = 'https://api.paystack.co';
const FRONTEND_URL = getFrontendUrl();

const sendError = (res, error, fallback) => res.status(error.statusCode || 500).json({
  success: false,
  message: error.statusCode ? error.message : fallback,
  ...(error.details ? { data: error.details } : {}),
});

const createRequest = async (req, res) => {
  try {
    const result = await service.createRequest(req.user.id, req.body);
    if (result.payment_required && result.payment.payment_method === 'paystack') {
      if (!PAYSTACK_SECRET_KEY) {
        return res.status(503).json({ success: false, message: 'Paystack is not configured. Choose bank transfer or try later.' });
      }
      const checkout = await axios.post(
        `${PAYSTACK_BASE_URL}/transaction/initialize`,
        {
          email: req.user.email,
          amount: Math.round(result.payment.amount * 100),
          reference: result.payment.reference,
          callback_url: `${FRONTEND_URL}/dashboard?listing_assistance_reference=${encodeURIComponent(result.payment.reference)}`,
          metadata: {
            payment_id: result.payment.id,
            user_id: req.user.id,
            request_id: result.request.id,
            payment_type: 'agent_access_fee',
          },
        },
        { headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' } }
      );
      result.payment.authorization_url = checkout.data?.data?.authorization_url;
      if (!result.payment.authorization_url) {
        throw new Error('Paystack did not return an authorization URL.');
      }
    }

    res.status(result.created ? 201 : 200).json({
      success: true,
      message: result.created
        ? result.payment_required
          ? 'Review the fee and complete payment to submit your listing-assistance request.'
          : 'Your listing-assistance request is saved and waiting for staff assignment.'
        : result.payment_required
          ? 'Continue with your existing listing-assistance payment.'
          : 'You already have a pending listing-assistance request.',
      data: result,
    });
  } catch (error) {
    sendError(res, error, 'Could not submit your listing-assistance request.');
  }
};

const verifyRequestPayment = async (req, res) => {
  try {
    const { reference } = req.params;
    const paymentResult = await db.query(
      `SELECT p.* FROM payments p
       JOIN landlord_listing_assistance_requests r ON r.payment_id = p.id
       WHERE p.transaction_reference = $1 AND p.user_id = $2
         AND p.payment_type = 'agent_access_fee'
       LIMIT 1`,
      [reference, req.user.id]
    );
    const payment = paymentResult.rows[0];
    if (!payment) {
      return res.status(404).json({ success: false, message: 'Listing-assistance payment not found' });
    }
    if (payment.payment_method !== 'paystack') {
      return res.status(400).json({ success: false, message: 'This payment is waiting for bank-transfer review' });
    }
    if (payment.payment_status !== 'completed') {
      if (!PAYSTACK_SECRET_KEY) {
        return res.status(503).json({ success: false, message: 'Paystack is not configured' });
      }
      const response = await axios.get(
        `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`,
        { headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}` } }
      );
      const transaction = response.data?.data;
      if (transaction?.status !== 'success') {
        return res.status(402).json({ success: false, message: 'Payment has not been confirmed yet' });
      }
      if (
        transaction.reference !== reference ||
        String(transaction.currency || '').toUpperCase() !== String(payment.currency || 'NGN').toUpperCase()
      ) {
        return res.status(400).json({ success: false, message: 'The payment reference or currency did not match' });
      }
      if (!amountMatchesStoredPayment(payment.amount, transaction.amount)) {
        return res.status(400).json({ success: false, message: 'The payment amount did not match the listed fee' });
      }
      const completion = await db.query(
        `UPDATE payments
         SET payment_status = 'completed',
             completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP),
             gateway_response = $1,
             payment_channel = $3
         WHERE id = $2 AND payment_status = 'pending'`,
        [JSON.stringify(transaction), payment.id, transaction.channel]
      );
      if (completion.rowCount === 0) {
        const latestPayment = await db.query(
          `SELECT payment_status FROM payments WHERE id = $1`,
          [payment.id]
        );
        if (latestPayment.rows[0]?.payment_status !== 'completed') {
          return res.status(409).json({ success: false, message: 'The payment is no longer pending' });
        }
      }
    }

    await service.activatePaidRequest(payment.id);
    return res.json({
      success: true,
      message: 'Payment confirmed. Your request is awaiting assignment.',
      data: { payment_id: payment.id, reference },
    });
  } catch (error) {
    req.logger.error('Verify listing-assistance payment error:', error);
    return sendError(res, error, 'Could not verify the listing-assistance payment.');
  }
};

const getLandlordStatus = async (req, res) => {
  try {
    res.json({ success: true, data: await service.getLandlordStatus(req.user.id) });
  } catch (error) {
    sendError(res, error, 'Could not load your listing-assistance status.');
  }
};

const listStaffRequests = async (req, res) => {
  try {
    res.json({ success: true, data: await service.listStaffRequests(req.user) });
  } catch (error) {
    sendError(res, error, 'Could not load listing-assistance requests.');
  }
};

const assignRequest = async (req, res) => {
  try {
    const result = await service.assignRequest(
      Number(req.params.requestId),
      Number(req.body.agentId),
      req.user
    );
    res.json({ success: true, message: 'Platform agent assigned successfully.', data: result });
  } catch (error) {
    sendError(res, error, 'Could not assign a platform agent.');
  }
};

module.exports = {
  createRequest,
  verifyRequestPayment,
  getLandlordStatus,
  listStaffRequests,
  assignRequest,
};
