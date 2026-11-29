const locations = require('../data/nigeriaLocations');
const { normalizeRole } = require('../config/utils/roleHierarchy');
const AdminAgentService = require('./adminAgentService');
const commissionConfig = require('../config/utils/commissionConfig');
const { buildReference } = require('../config/utils/referenceGenerator');
const logger = require('../config/utils/logger');

const normalize = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

const findState = (value) => {
  const key = normalize(value);
  return locations.find((location) => [
    location.state,
    location.displayName,
    location.slug,
    ...(location.state === 'FCT' ? ['abuja', 'fct abuja', 'federal capital territory'] : []),
  ].some((name) => normalize(name) === key));
};

const findLga = (state, value) => {
  const key = normalize(value);
  return state?.lgas.find((name) => normalize(name) === key) || null;
};

const fail = (statusCode, message, details = null) =>
  Object.assign(new Error(message), { statusCode, details });

const isAgentEligibleForLocation = (agent, state, lga) => {
  const agentState = findState(agent.assigned_state);
  if (!agentState || agentState.state !== state.state) return false;
  const assignedLga = String(agent.assigned_lga || '').trim();
  return !assignedLga || findLga(state, assignedLga) === lga;
};

const assertStaffScope = (actor, request) => {
  const role = normalizeRole(actor?.user_type);
  if (role === 'super_admin') return;

  const requestState = findState(request.state_name);
  const actorState = findState(actor?.assigned_state);
  if (!requestState || !actorState || requestState.state !== actorState.state) {
    throw fail(403, 'This request is outside your assigned state.');
  }

  if (role === 'lga_admin') {
    const assignedLga = findLga(
      requestState,
      String(actor.assigned_lga || '').trim() || actor.assigned_city
    );
    if (!assignedLga || normalize(assignedLga) !== normalize(request.lga_name)) {
      throw fail(403, 'This request is outside your assigned local government area.');
    }
    return;
  }

  if (role !== 'state_admin') {
    throw fail(403, 'You are not authorized to manage listing-assistance requests.');
  }
};

const createListingAssistanceService = ({
  db,
  notify = async () => {},
  adminAgentService = AdminAgentService,
  getAgentAccessFee = async () => commissionConfig.get('agent_access_fee_total', 5000),
}) => {
  const notifySafely = async (...args) => {
    try {
      await notify(...args);
    } catch (error) {
      logger.error('Listing-assistance notification delivery failed:', error);
    }
  };

  const resolveLocation = async (stateId, lgaName) => {
    const result = await db.query('SELECT id, state_name FROM states WHERE id = $1 LIMIT 1', [stateId]);
    const stateRow = result.rows[0];
    if (!stateRow) throw fail(400, 'Choose a valid state.');
    const state = findState(stateRow.state_name);
    if (!state) throw fail(400, 'The selected state is not supported.');
    const lga = findLga(state, lgaName);
    if (!lga) throw fail(400, 'Choose a valid local government area for this state.');
    return { state, lga, stateId: stateRow.id };
  };

  const getEligibleAgents = async (request, executor = db) => {
    const state = findState(request.state_name);
    if (!state) return [];

    const result = await executor.query(
      `      SELECT pa.agent_user_id AS id, u.full_name,
              u.assigned_state,
              COALESCE(NULLIF(BTRIM(u.assigned_lga), ''), NULLIF(BTRIM(u.assigned_city), '')) AS assigned_lga
       FROM platform_agents pa
       JOIN users u ON u.id = pa.agent_user_id
       WHERE pa.is_active = TRUE
         AND u.user_type = 'agent'
         AND u.is_active IS DISTINCT FROM FALSE
         AND u.deleted_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM landlord_agents active_assignment
           WHERE active_assignment.agent_user_id = u.id
             AND active_assignment.status = 'active'
         )
         AND NOT EXISTS (
           SELECT 1 FROM landlord_agents prior_assignment
           WHERE prior_assignment.landlord_user_id = $1
             AND prior_assignment.agent_user_id = u.id
         )
       ORDER BY u.full_name ASC`,
      [request.landlord_user_id]
    );

    return result.rows.filter((agent) => isAgentEligibleForLocation(agent, state, request.lga_name));
  };

  const getPaidAgentAccess = async (landlordUserId) => {
    const result = await db.query(
      `SELECT id FROM payments
       WHERE user_id = $1 AND payment_type = 'agent_access_fee'
         AND payment_status = 'completed'
       LIMIT 1`,
      [landlordUserId]
    );
    return result.rows.length > 0;
  };

  const ensureAssistancePayment = async (request, landlordUserId, amount, paymentMethod) => {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const lockedRequest = await client.query(
        `SELECT * FROM landlord_listing_assistance_requests
         WHERE id = $1 AND landlord_user_id = $2
         FOR UPDATE`,
        [request.id, landlordUserId]
      );
      const currentRequest = lockedRequest.rows[0];
      if (!currentRequest || currentRequest.status !== 'awaiting_payment') {
        throw fail(409, 'This assistance request is no longer waiting for payment.');
      }

      let payment = null;
      if (currentRequest.payment_id) {
        const existingPayment = await client.query(
          `SELECT id, amount, currency, transaction_reference, payment_method, payment_status
           FROM payments WHERE id = $1 AND user_id = $2
             AND payment_type = 'agent_access_fee'
           FOR UPDATE`,
          [currentRequest.payment_id, landlordUserId]
        );
        payment = existingPayment.rows[0] || null;
      }

      if (payment?.payment_status === 'pending') {
        await client.query('COMMIT');
        return { request: currentRequest, payment };
      }

      if (!payment || ['failed', 'cancelled'].includes(payment.payment_status)) {
        const paymentResult = await client.query(
          `INSERT INTO payments
             (user_id, payment_type, amount, currency, payment_method, payment_status)
           VALUES ($1, 'agent_access_fee', $2, 'NGN', $3, 'pending')
           RETURNING id, amount, currency, payment_method, payment_status`,
          [landlordUserId, amount, paymentMethod]
        );
        payment = paymentResult.rows[0];
        const reference = buildReference(
          'AGENT_ACCESS',
          landlordUserId,
          request.id,
          payment.id,
          Date.now()
        );
        await client.query(
          'UPDATE payments SET transaction_reference = $1 WHERE id = $2',
          [reference, payment.id]
        );
        const updatedRequest = await client.query(
          `UPDATE landlord_listing_assistance_requests
           SET payment_id = $2, payment_method = $3, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND status = 'awaiting_payment'
           RETURNING *`,
          [request.id, payment.id, paymentMethod]
        );
        if (!updatedRequest.rows[0]) {
          throw fail(409, 'This assistance request is no longer waiting for payment.');
        }
        payment.transaction_reference = reference;
        await client.query('COMMIT');
        return { request: updatedRequest.rows[0], payment };
      }

      if (payment.payment_status === 'completed') {
        await client.query('COMMIT');
        return { request: currentRequest, payment };
      }

      throw fail(409, 'The previous payment attempt is not available. Please contact support.');
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        logger.error('Listing-assistance payment rollback failed:', rollbackError);
      }
      throw error;
    } finally {
      client.release();
    }
  };

  const createRequest = async (
    landlordUserId,
    {
      stateId,
      lgaName,
      propertyId = null,
      paymentMethod = null,
      paymentConsent = false,
      consentedAmount = null,
    }
  ) => {
    const location = await resolveLocation(stateId, lgaName);
    let property = null;
    if (propertyId !== null && propertyId !== undefined && propertyId !== '') {
      const propertyResult = await db.query(
        `SELECT p.id, p.state_id, p.lga_name, s.state_name
         FROM properties p
         JOIN states s ON s.id = p.state_id
         WHERE p.id = $1 AND p.landlord_id = $2
         LIMIT 1`,
        [propertyId, landlordUserId]
      );
      property = propertyResult.rows[0];
      if (!property) throw fail(400, 'Choose one of your properties.');
      const propertyState = findState(property.state_name);
      const propertyLga = findLga(propertyState, property.lga_name);
      if (
        !propertyState || propertyState.state !== location.state.state ||
        !propertyLga || normalize(propertyLga) !== normalize(location.lga)
      ) {
        throw fail(400, 'The selected property does not match the requested state and local government area.');
      }
    }

    const activeAssignment = await db.query(
      `SELECT id FROM landlord_agents
       WHERE landlord_user_id = $1 AND status = 'active'
       LIMIT 1`,
      [landlordUserId]
    );
    if (activeAssignment.rows.length) {
      throw fail(409, 'A property agent is already assigned to your account.');
    }

    if (paymentMethod && !['paystack', 'bank_transfer'].includes(paymentMethod)) {
      throw fail(400, 'Choose Paystack or bank transfer.');
    }

    const paidAccess = await getPaidAgentAccess(landlordUserId);
    const amount = Number(await getAgentAccessFee());
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('The current agent-access fee is not configured correctly.');
    }
    const requestConditions = [
      landlordUserId,
      location.stateId,
      location.lga,
      property?.id || null,
    ];
    let existingRequest = await db.query(
      `SELECT * FROM landlord_listing_assistance_requests
       WHERE landlord_user_id = $1 AND state_id = $2
         AND lower(lga_name) = lower($3)
         AND property_id IS NOT DISTINCT FROM $4
         AND status IN ('awaiting_assignment', 'awaiting_payment')
       ORDER BY created_at DESC LIMIT 1`,
      requestConditions
    );
    let request = existingRequest.rows[0] || null;
    let created = false;

    if (!request) {
      const otherOpenRequest = await db.query(
        `SELECT r.id, r.state_id, r.lga_name, r.property_id, r.state_name,
                r.status, pay.payment_method, pay.payment_status
         FROM landlord_listing_assistance_requests r
         LEFT JOIN payments pay ON pay.id = r.payment_id
         WHERE r.landlord_user_id = $1
           AND r.status IN ('awaiting_assignment', 'awaiting_payment')
         ORDER BY r.updated_at DESC LIMIT 1`,
        [landlordUserId]
      );
      if (otherOpenRequest.rows[0]) {
        const pending = otherOpenRequest.rows[0];
        throw fail(409, 'Finish your existing listing-assistance request before starting another.', {
          pending_request: {
            id: pending.id,
            state_id: pending.state_id,
            state_name: pending.state_name,
            lga_name: pending.lga_name,
            property_id: pending.property_id,
            status: pending.status,
            payment_method: pending.payment_method,
            payment_status: pending.payment_status,
          },
        });
      }
    }

    if (!request && !paidAccess) {
      if (paymentConsent !== true) {
        throw fail(400, 'Confirm the current agent-access fee before continuing.', {
          amount,
          currency: 'NGN',
        });
      }
      if (!Number.isFinite(Number(consentedAmount)) || Number(consentedAmount) !== amount) {
        throw fail(409, 'The agent-access fee changed. Review the current fee and confirm again.', {
          agent_access_fee: { amount, currency: 'NGN' },
        });
      }
    }
    if (!paidAccess && !request && !paymentMethod) {
      throw fail(402, 'Payment is required before requesting listing assistance.', {
        amount,
        currency: 'NGN',
        payment_methods: ['paystack', 'bank_transfer'],
      });
    }

    if (!request) {
      const requestStatus = paidAccess ? 'awaiting_assignment' : 'awaiting_payment';
      const result = await db.query(
        `INSERT INTO landlord_listing_assistance_requests
           (landlord_user_id, property_id, state_id, state_name, lga_name,
            status, payment_method)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT DO NOTHING
         RETURNING *`,
        [
          landlordUserId,
          property?.id || null,
          location.stateId,
          location.state.displayName,
          location.lga,
          requestStatus,
          paidAccess ? null : paymentMethod,
        ]
      );
      request = result.rows[0] || null;
      created = Boolean(request);
    }

    if (!request) {
      existingRequest = await db.query(
        `SELECT * FROM landlord_listing_assistance_requests
         WHERE landlord_user_id = $1 AND state_id = $2
           AND lower(lga_name) = lower($3)
           AND property_id IS NOT DISTINCT FROM $4
           AND status IN ('awaiting_assignment', 'awaiting_payment')
         ORDER BY created_at DESC LIMIT 1`,
        requestConditions
      );
      request = existingRequest.rows[0];
      if (!request) throw fail(409, 'A request could not be created. Please try again.');
    }

    if (request.status === 'awaiting_payment') {
      const ensured = await ensureAssistancePayment(request, landlordUserId, amount, paymentMethod);
      request = ensured.request;
      const payment = ensured.payment;
      if (payment.payment_status === 'completed') {
        await activatePaidRequest(payment.id);
        return { request: { ...request, status: 'awaiting_assignment' }, created, payment_required: false };
      }
      return {
        request,
        created,
        payment_required: true,
        payment: {
          id: payment.id,
          amount: Number(payment.amount),
          currency: payment.currency || 'NGN',
          payment_method: payment.payment_method,
          reference: payment.transaction_reference,
          payment_status: payment.payment_status,
        },
      };
    }

    if (created && request.status === 'awaiting_assignment') {
      const staff = await db.query(
        `SELECT id FROM users
         WHERE user_type IN ('admin', 'super_admin')
           AND is_active IS DISTINCT FROM FALSE AND deleted_at IS NULL`
      );
      await Promise.all(staff.rows.map((row) => notifySafely(
        row.id,
        'listing_assistance_request',
        'Landlord listing help requested',
        `A landlord requested listing assistance in ${location.lga}, ${location.state.displayName}.`,
        '/admin/agents?tab=listing-assistance',
        `listing-assistance-request-${request.id}`
      )));
    }

    return { request, created, payment_required: false };
  };

  const getLandlordStatus = async (landlordUserId) => {
    const [assignments, requests, paidAccess, amount] = await Promise.all([
      db.query(
        `SELECT la.*, u.full_name AS agent_name
         FROM landlord_agents la
         JOIN users u ON u.id = la.agent_user_id
         WHERE la.landlord_user_id = $1 AND la.status = 'active'
         ORDER BY la.created_at DESC`,
        [landlordUserId]
      ),
      db.query(
        `SELECT r.*, p.title AS property_title,
                pay.transaction_reference, pay.amount AS payment_amount,
                pay.payment_status, pay.payment_method AS recorded_payment_method,
                transfer.status AS transfer_status, transfer.review_note AS transfer_review_note
         FROM landlord_listing_assistance_requests r
         LEFT JOIN properties p ON p.id = r.property_id
         LEFT JOIN payments pay ON pay.id = r.payment_id
         LEFT JOIN bank_transfer_payments transfer ON transfer.reference = pay.transaction_reference
         WHERE r.landlord_user_id = $1
         ORDER BY r.created_at DESC
         LIMIT 50`,
        [landlordUserId]
      ),
      getPaidAgentAccess(landlordUserId),
      getAgentAccessFee(),
    ]);
    return {
      assignments: assignments.rows,
      requests: requests.rows,
      agent_access_paid: paidAccess,
      agent_access_fee: { amount: Number(amount), currency: 'NGN' },
    };
  };

  const activatePaidRequest = async (paymentId) => {
    const requestResult = await db.query(
      `SELECT r.*, p.user_id, p.payment_status
       FROM landlord_listing_assistance_requests r
       JOIN payments p ON p.id = r.payment_id
       WHERE r.payment_id = $1 AND r.status = 'awaiting_payment'
         AND p.payment_type = 'agent_access_fee'
         AND p.payment_status = 'completed'
       LIMIT 1`,
      [paymentId]
    );
    const pendingRequest = requestResult.rows[0];
    if (!pendingRequest) return { activated: false };

    const { distributeAgentAccessFee } = require('./commissionService');
    await distributeAgentAccessFee({
      paymentId,
      userId: pendingRequest.user_id,
      assignedAgentId: null,
      assignedLawyerId: null,
      stateId: pendingRequest.state_id,
      lgaName: pendingRequest.lga_name,
    });

    const updated = await db.query(
      `UPDATE landlord_listing_assistance_requests
       SET status = 'awaiting_assignment', updated_at = CURRENT_TIMESTAMP
       WHERE payment_id = $1 AND status = 'awaiting_payment'
       RETURNING *`,
      [paymentId]
    );
    const request = updated.rows[0];
    if (!request) return { activated: false };

    const staff = await db.query(
      `SELECT id FROM users
       WHERE user_type IN ('admin', 'super_admin')
         AND is_active IS DISTINCT FROM FALSE AND deleted_at IS NULL`
    );
    await Promise.all(staff.rows.map((row) => notifySafely(
      row.id,
      'listing_assistance_request',
      'Landlord listing help requested',
      `A landlord paid for listing assistance in ${request.lga_name}, ${request.state_name}.`,
      '/admin/agents?tab=listing-assistance',
      `listing-assistance-request-${request.id}`
    )));
    await notifySafely(
      request.landlord_user_id,
      'listing_assistance_payment_confirmed',
      'Listing assistance payment confirmed',
      'Your payment is confirmed. Your request is saved and awaiting assignment.',
      '/my-properties',
      `listing-assistance-payment-${request.id}`
    );
    return { activated: true, request };
  };

  const listStaffRequests = async (actor) => {
    const role = normalizeRole(actor?.user_type);
    let scopeSql = '';
    const scopeParams = [];

    if (role !== 'super_admin') {
      const state = findState(actor?.assigned_state);
      if (!state) throw fail(403, 'You are not authorized to manage listing-assistance requests.');

      const stateNames = [
        state.state,
        state.displayName,
        state.slug,
        ...(state.state === 'FCT' ? ['abuja', 'fct abuja', 'federal capital territory'] : []),
      ].map(normalize);
      scopeSql = ' AND LOWER(BTRIM(r.state_name)) = ANY($1::text[])';
      scopeParams.push(stateNames);

      if (role === 'lga_admin') {
        const assignedLga = findLga(
          state,
          String(actor.assigned_lga || '').trim() || actor.assigned_city
        );
        if (!assignedLga) throw fail(403, 'You are not authorized to manage listing-assistance requests.');
        scopeSql += ' AND LOWER(BTRIM(r.lga_name)) = $2';
        scopeParams.push(normalize(assignedLga));
      } else if (role !== 'state_admin') {
        throw fail(403, 'You are not authorized to manage listing-assistance requests.');
      }
    }

    const result = await db.query(
      `SELECT r.*, u.full_name AS landlord_name,
              p.title AS property_title
       FROM landlord_listing_assistance_requests r
       JOIN users u ON u.id = r.landlord_user_id
       LEFT JOIN properties p ON p.id = r.property_id
       WHERE r.status = 'awaiting_assignment'
       ${scopeSql}
       ORDER BY r.created_at ASC
       LIMIT 200`,
      scopeParams
    );

    return Promise.all(result.rows.map(async (request) => ({
      ...request,
      eligible_agents: await getEligibleAgents(request),
    })));
  };

  const assignRequest = async (requestId, agentId, actor) => {
    const client = await db.connect();
    let assignment;
    let request;
    try {
      await client.query('BEGIN');
      const requestResult = await client.query(
        `SELECT * FROM landlord_listing_assistance_requests
         WHERE id = $1 FOR UPDATE`,
        [requestId]
      );
      request = requestResult.rows[0];
      if (!request) throw fail(404, 'Listing-assistance request not found.');
      assertStaffScope(actor, request);
      if (request.status !== 'awaiting_assignment') {
        throw fail(409, 'This request has already been assigned or closed.');
      }

      const eligibleAgents = await getEligibleAgents(request, client);
      const agent = eligibleAgents.find((candidate) => Number(candidate.id) === Number(agentId));
      if (!agent) throw fail(400, 'Choose an available platform agent assigned to this state and local government area.');

      assignment = await adminAgentService.assignListingAssistanceAgent(
        client,
        request.landlord_user_id,
        agent.id,
        actor.id,
        request.id
      );

      const updated = await client.query(
        `UPDATE landlord_listing_assistance_requests
         SET status = 'assigned', assigned_agent_user_id = $2,
             assigned_by_user_id = $3, landlord_agent_assignment_id = $4,
             assigned_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND status = 'awaiting_assignment'
         RETURNING *`,
        [request.id, agent.id, actor.id, assignment.id]
      );
      if (!updated.rows[0]) throw fail(409, 'This request has already been assigned or closed.');
      request = updated.rows[0];
      await client.query('COMMIT');
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        logger.error('Listing-assistance assignment rollback failed:', rollbackError);
      }
      if (error.code === '23505') {
        throw fail(409, 'The landlord or agent already has an active assignment.');
      }
      throw error;
    } finally {
      client.release();
    }

    await notifySafely(
      request.landlord_user_id,
      'listing_assistance_assigned',
      'Listing assistance assigned',
      'A platform agent has been assigned to help with your property listing. This service is free.',
      '/my-properties',
      `listing-assistance-assigned-${request.id}`
    );
    return { request, assignment };
  };

  return {
    createRequest,
    getLandlordStatus,
    listStaffRequests,
    assignRequest,
    getEligibleAgents,
    activatePaidRequest,
  };
};

module.exports = {
  createListingAssistanceService,
  isAgentEligibleForLocation,
  assertStaffScope,
};
