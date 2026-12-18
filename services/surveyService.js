/**
 * Onboarding survey service: response lifecycle + gate status.
 */

const crypto = require('crypto');
const axios = require('../config/utils/ssrfGuard');
const db = require('../config/middleware/database');
const survey = require('../config/survey');
const surveyBoundary = require('./surveyBoundary');
const { surveyContact } = require('../config/utils/surveyContact');

// New codes carry the ARH platform prefix; historical RH... codes remain
// valid because respondent_code lookups are exact-match.
const generateRespondentCode = () =>
  `ARH${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

const generateResumeToken = () =>
  crypto.randomBytes(24).toString('base64url');

// â”€â”€ Location / VPN gate â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// The survey only runs inside the configured area and blocks VPN/proxy IPs.


// ── Location / VPN gate ────────────────────────────────────────────────────
// The survey only runs in the state + LGA combinations enabled by the super
// admin (GPS-derived, name-matched). VPN/proxy IPs are blocked — even for a
// Nigerian IP, a device outside the enabled LGA is refused.

const normalizeName = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();

const stateMatches = (a, b) => {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return false;
  return (
    na === nb ||
    na.includes(nb) ||
    nb.includes(na) ||
    /fct|federal/.test(na + ' ' + nb)
  );
};

const lgaMatches = (a, b) => {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  return Boolean(na) && Boolean(nb) && (na === nb || na.includes(nb) || nb.includes(na));
};

const isAllowedSurveyLocation = (config, deviceState, deviceLga) => {
  if (!deviceLga) return false;
  return config.locations.some(
    (l) => l.enabled !== false && stateMatches(l.state_name, deviceState) && lgaMatches(l.lga_name, deviceLga)
  );
};

// Boundary (polygon) matching: names come from the GADM-derived boundary file
// and may omit spaces ("AbaNorth", "FederalCapitalTerritory"), so compare with
// an aggressive key that is case/space/punctuation-insensitive.
const isAllowedSurveyBoundaryLocation = (config, deviceState, deviceLga) =>
  config.locations.some(
    (l) =>
      l.enabled !== false &&
      surveyBoundary.stateKeyMatches(l.state_name, deviceState) &&
      surveyBoundary.lgaKeyMatches(l.lga_name, deviceLga)
  );

// app_settings stores {"value": "..."} inside JSONB.
const getSurveyLocationConfig = async () => {
  const [scopeRow, locationsRow] = await Promise.all([
    db.query(`SELECT value FROM app_settings WHERE key = 'survey_allowed_scope'`),
    db.query(`SELECT value FROM app_settings WHERE key = 'survey_allowed_locations'`),
  ]);
  const scope = scopeRow.rows[0]?.value?.value || 'lga_list';
  let locations = [];
  try {
    locations = JSON.parse(locationsRow.rows[0]?.value?.value || '[]');
  } catch {
    locations = [];
  }
  if (!Array.isArray(locations)) locations = [];
  return { scope, locations };
};

exports.getSurveyLocationConfigForAdmin = async () => getSurveyLocationConfig();

// Drop any answer key that is not part of the CURRENT questionnaire. This
// keeps analysis lists safe when the questionnaire is edited between deploys
// and stops junk keys from bots reaching the analysis tables.
const normalizeAnswers = (type, answers) => {
  const questionnaire = survey.getQuestionnaire(type);
  if (!questionnaire) return {};
  const known = new Set(questionnaire.questions.map((question) => question.key));
  const cleaned = {};
  for (const [key, value] of Object.entries(answers || {})) {
    if (known.has(key)) cleaned[key] = value;
  }
  return cleaned;
};

// A respondent who recently completed the same survey with the same name,
// phone AND state-of-origin (even from a different Google account) is a
// duplicate entry.
const findRecentCompletedRespondent = async (type, phone, name, stateOfOrigin, days = 30) => {
  if (!phone || !name) return null;
  const result = await db.query(
    `SELECT id, respondent_code
     FROM survey_responses
     WHERE survey_type = $1
       AND respondent_phone = $2
       AND LOWER(COALESCE(respondent_name, '')) = LOWER(COALESCE($3, ''))
       AND respondent_state_of_origin IS NOT DISTINCT FROM NULLIF($4, '')
       AND completed_at IS NOT NULL
       AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION}
       AND completed_at >= CURRENT_TIMESTAMP - ($5::int * INTERVAL '1 day')
     ORDER BY completed_at DESC
     LIMIT 1`,
    [type, phone, name, stateOfOrigin || null, days]
  );
  return result.rows[0] || null;
};


// Public: gate status for the client (enabled + allowed state/LGA list).
exports.getSurveyLocationConfig = async (req, res) => {
  try {
    const flags = require('../config/middleware/featureFlags').getFeatureFlagsMap;
    const map = await flags();
    const gateEnabled = map.survey_location_gate === true;
    const config = await getSurveyLocationConfig();

    return res.json({
      success: true,
      data: {
        gate_enabled: gateEnabled,
        scope: gateEnabled ? config.scope : null,
        boundary_available: surveyBoundary.boundariesReady(),
        allowed_locations: gateEnabled
          ? config.locations.map((l) => ({
              state_name: String(l.state_name || '').trim(),
              lga_name: String(l.lga_name || '').trim(),
            }))
          : [],
      },
    });
  } catch (error) {
    req.logger.error('Survey location config error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load survey location config' });
  }
};

// ── IP verdict: BLOCK only when every available provider agrees ────────────
// Nigerian mobile/ISP IPs are frequently mis-flagged by single geo providers,
// so a lone "foreign" or "proxy" reading is treated as a false positive.
const ipIsForeignOrVpn = (verdicts) => {
  if (verdicts.length === 0) return false;
  const anyClean = verdicts.some(
    (v) =>
      (!v.country_code || v.country_code === 'NG') &&
      !v.proxy &&
      !v.hosting &&
      !v.vpn
  );
  if (anyClean) return false;

  const allForeign = verdicts.every(
    (v) => v.country_code && v.country_code !== 'NG'
  );
  const allVpn = verdicts.every((v) => v.proxy || v.hosting || v.vpn);
  return allForeign || allVpn;
};

const getIpVerdictsFor = async (req) => {
  const { getClientIp, getIpVerdicts } = require('../config/utils/ipGeo');
  const ip = getClientIp(req);
  return getIpVerdicts(ip);
};

// Public: verify the device is inside an ENABLED state + LGA and not on a VPN.
exports.checkSurveyLocation = async (req, res) => {
  try {
    const flags = require('../config/middleware/featureFlags').getFeatureFlagsMap;
    const map = await flags();
    if (map.survey_location_gate !== true) {
      return res.json({ success: true, data: { allowed: true, reason: null } });
    }

    const config = await getSurveyLocationConfig();
    const deviceState = String(req.query.state || req.query.state_name || '').trim();
    const deviceLga = String(req.query.lga || req.query.lga_name || '').trim();

    if (!deviceLga) {
      return res.json({
        success: true,
        data: { allowed: false, reason: 'location_required' },
      });
    }

    const verdicts = await getIpVerdictsFor(req);

    // 1) VPN / foreign-IP consensus — blocks even legit-LGA devices on VPNs.
    if (ipIsForeignOrVpn(verdicts)) {
      const vpnFlagged = verdicts.some((v) => v.proxy || v.hosting || v.vpn);
      return res.json({
        success: true,
        data: {
          allowed: false,
          reason: vpnFlagged ? 'vpn_detected' : 'outside_nigeria',
          ip_country: verdicts[0]?.country_code || null,
        },
      });
    }

    // 2) Exact state + LGA match against the enabled list.
    if (!isAllowedSurveyLocation(config, deviceState, deviceLga)) {
      return res.json({
        success: true,
        data: {
          allowed: false,
          reason: 'lga_not_allowed',
          device_state: deviceState,
          device_lga: deviceLga,
        },
      });
    }

    return res.json({
      success: true,
      data: {
        allowed: true,
        reason: null,
        ip_country: verdicts[0]?.country_code || null,
        device_state: deviceState,
        device_lga: deviceLga,
      },
    });
  } catch (error) {
    req.logger.error('Survey location check error:', error);
    return res.status(500).json({ success: false, message: 'Failed to check survey location' });
  }
};

// Public: verify GPS coordinates against the official LGA boundary polygons.
// Preferred over the name-based GET /location-check once geo/nigeria_lgas.json
// is present (boundary_available). VPN/foreign-IP consensus still applies.
exports.verifySurveyLocation = async (req, res) => {
  try {
    const flags = require('../config/middleware/featureFlags').getFeatureFlagsMap;
    const map = await flags();
    // Gate OFF = the public survey is closed (marketing agents never reach here).
    if (map.survey_location_gate !== true) {
      return res.json({
        success: true,
        data: { allowed: false, reason: 'survey_closed', boundary_available: true },
      });
    }

    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ success: false, message: 'Valid latitude and longitude are required.' });
    }

    const verdicts = await getIpVerdictsFor(req);
    if (ipIsForeignOrVpn(verdicts)) {
      const vpnFlagged = verdicts.some((v) => v.proxy || v.hosting || v.vpn);
      return res.json({
        success: true,
        data: {
          allowed: false,
          reason: vpnFlagged ? 'vpn_detected' : 'outside_nigeria',
          ip_country: verdicts[0]?.country_code || null,
          boundary_available: true,
        },
      });
    }

    if (!surveyBoundary.boundariesReady()) {
      // Boundaries not deployed yet — client falls back to the name-based check.
      return res.json({
        success: true,
        data: { allowed: false, boundary_available: false },
      });
    }

    const hit = surveyBoundary.resolve(lat, lng);
    if (!hit) {
      return res.json({
        success: true,
        data: { allowed: false, reason: 'outside_nigeria', boundary_available: true },
      });
    }

    const config = await getSurveyLocationConfig();
    const allowed = isAllowedSurveyBoundaryLocation(config, hit.state, hit.lga);

    return res.json({
      success: true,
      data: {
        allowed,
        reason: allowed ? null : config.locations.length ? 'boundary_out' : 'lga_not_allowed',
        boundary_available: true,
        state_name: hit.state,
        lga_name: hit.lga,
        device_state: hit.state,
        device_lga: hit.lga,
      },
    });
  } catch (error) {
    req.logger.error('Survey location verify error:', error);
    return res.status(500).json({ success: false, message: 'Failed to verify survey location' });
  }
};

// Server-side enforcement used at draft/submit time.
const isAgentEntry = req => req.user?.user_type === 'marketing_agent';
const enforceLocationGate = async (req, body) => {
  const flags = require('../config/middleware/featureFlags').getFeatureFlagsMap;
  const map = await flags();
  // Gate OFF = the PUBLIC survey is closed; marketing-agent (field/paper)
  // entries remain allowed since they capture responses on behalf of the
  // platform outside the self-serve link.
  if (map.survey_location_gate !== true) {
    return isAgentEntry(req, body)
      ? { allowed: true }
      : { allowed: false, reason: 'survey_closed' };
  }

  const config = await getSurveyLocationConfig();
  const deviceState = String(body.state_name || body.state || '').trim();
  const deviceLga = String(body.lga_name || body.lga || '').trim();

  if (!deviceLga) return { allowed: false, reason: 'location_required' };

  const verdicts = await getIpVerdictsFor(req);
  if (ipIsForeignOrVpn(verdicts)) {
    const vpnFlagged = verdicts.some((v) => v.proxy || v.hosting || v.vpn);
    return { allowed: false, reason: vpnFlagged ? 'vpn_detected' : 'outside_nigeria' };
  }

  if (!isAllowedSurveyLocation(config, deviceState, deviceLga)) {
    return { allowed: false, reason: 'lga_not_allowed' };
  }

  return { allowed: true };
};

const LOCATION_REASONS = {
  location_required: 'We could not confirm your location. Please enable location access and try again.',
  lga_not_allowed: 'The survey is not available yet for you in this local government area.',
  boundary_out:
    'Your device is outside the enabled survey boundary. Eligibility is checked against official local-government lines — if you are right on the boundary, normal GPS error can place you just outside. Retry from a clearer spot, or contact the survey team if you believe you qualify.',
  vpn_detected: 'VPN connections are not allowed for this survey. Please turn off your VPN and try again.',
  outside_nigeria: 'This survey is only available to respondents in Nigeria.',
  survey_closed: 'This survey is closed at the moment. Please check back later.',
};

const ensureSchema = async () => {
  await db.query(`
    ALTER TABLE users
      ADD COLUMN IF NOT EXISTS survey_part_a_completed_at TIMESTAMP,
      ADD COLUMN IF NOT EXISTS survey_completed_at TIMESTAMP,
      ADD COLUMN IF NOT EXISTS survey_exempt BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS survey_chunk_push_count INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS survey_chunk_pushed_at TIMESTAMP
  `);
  await db.query(`
    ALTER TABLE survey_responses
      ADD COLUMN IF NOT EXISTS agent_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS agent_name VARCHAR(200),
      ADD COLUMN IF NOT EXISTS agent_phone VARCHAR(30),
      ADD COLUMN IF NOT EXISTS agent_lga VARCHAR(120),
      ADD COLUMN IF NOT EXISTS agent_location VARCHAR(255),
      ADD COLUMN IF NOT EXISTS superseded_at TIMESTAMP,
      ADD COLUMN IF NOT EXISTS resume_token VARCHAR(64)
  `);
};

const SURVEY_LINK_WINDOW_DAYS_DEFAULT = 365;

const getSurveyLinkWindowDays = async () => {
  try {
    const result = await db.query(
      `SELECT value FROM commission_config WHERE key = 'marketing_agent_survey_link_days' LIMIT 1`
    );
    const days = Number(result.rows[0]?.value);
    return Number.isFinite(days) && days > 0 ? days : SURVEY_LINK_WINDOW_DAYS_DEFAULT;
  } catch {
    return SURVEY_LINK_WINDOW_DAYS_DEFAULT;
  }
};

/**
 * Attach a marketing agent's field capture to the account that person just opened.
 *
 * Without this the new account looks un-surveyed, so the app auto-opens the survey
 * and asks them to do work the agent already did for them. Matching is by phone
 * first; email only breaks a tie. The most recent capture is linked and any older
 * duplicates for the same person are superseded, so the account keeps one record.
 */
exports.linkFieldCaptureToNewUser = async ({ newUserId, userType, phone, email }) => {
  if (!newUserId || !phone) return null;

  try {
    await ensureSchema();

    const surveyType = userType === 'landlord' ? 'landlord' : 'tenant';
    const windowDays = await getSurveyLinkWindowDays();
    const cleanEmail = String(email || '').trim();

    // Phone first — that is what a field capture always has.
    let matches = await db.query(
      `SELECT id
         FROM survey_responses
        WHERE survey_type = $1
          AND completed_at IS NOT NULL
          AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION}
          AND user_id IS NULL
          AND respondent_phone = $2
          AND completed_at >= CURRENT_TIMESTAMP - ($3::int * INTERVAL '1 day')
        ORDER BY completed_at DESC, id DESC`,
      [surveyType, phone, windowDays]
    );

    // Email is only a tiebreaker when the phone found nothing.
    if (!matches.rows.length && cleanEmail) {
      matches = await db.query(
        `SELECT id
           FROM survey_responses
          WHERE survey_type = $1
            AND completed_at IS NOT NULL
            AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION}
            AND user_id IS NULL
            AND LOWER(respondent_email) = LOWER($2)
            AND completed_at >= CURRENT_TIMESTAMP - ($3::int * INTERVAL '1 day')
          ORDER BY completed_at DESC, id DESC`,
        [surveyType, cleanEmail, windowDays]
      );
    }

    if (!matches.rows.length) return null;

    const [mostRecent, ...older] = matches.rows;

    await db.query(
      `UPDATE survey_responses SET user_id = $2 WHERE id = $1 AND user_id IS NULL`,
      [mostRecent.id, newUserId]
    );

    // The linked capture is completed; stamp the account too so the chunk
    // push (which excludes completed users) and every other completed
    // check agree, instead of relying on the response row alone.
    await db.query(
      `UPDATE users
          SET survey_part_a_completed_at = COALESCE(survey_part_a_completed_at, CURRENT_TIMESTAMP),
              survey_completed_at = COALESCE(survey_completed_at, CURRENT_TIMESTAMP)
        WHERE id = $1`,
      [newUserId]
    );

    if (older.length) {
      await db.query(
        `UPDATE survey_responses
            SET superseded_at = CURRENT_TIMESTAMP
          WHERE id = ANY($1::int[]) AND user_id IS NULL`,
        [older.map((row) => row.id)]
      );
    }

    return { linked_response_id: mostRecent.id, superseded: older.length };
  } catch (error) {
    return null;
  }
};

exports.getMySurveyStatus = async (req, res) => {
  try {
    await ensureSchema();

    const userResult = await db.query(
      `SELECT survey_part_a_completed_at, survey_completed_at, survey_exempt, survey_chunk_push_count, survey_chunk_pushed_at, created_at
       FROM users WHERE id = $1`,
      [req.user.id]
    );
    const row = userResult.rows[0] || {};

    const existing = await db.query(
      `SELECT id, survey_type, source, part_a_completed_at, completed_at, answers
       FROM survey_responses WHERE user_id = $1 AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION} ORDER BY id DESC LIMIT 1`,
      [req.user.id]
    );

    const exempt = row.survey_exempt === true;
    const response = existing.rows[0] || null;
    const surveyType = req.user.user_type === 'landlord' ? 'landlord' : 'tenant';
    const completed = Boolean(row.survey_completed_at || (response && response.completed_at));
    const answers = (response && response.answers) || {};
    const missing = completed ? [] : survey.getMissingQuestions(surveyType, answers);
    const totalQuestions = survey.getQuestions(surveyType).length;
    const answeredCount = Math.max(0, totalQuestions - missing.length);
    const pushCount = Number(row.survey_chunk_push_count || 0);
    const requiredAnswered = Math.min(totalQuestions, pushCount * 5);
    const chunkGate = !exempt && !completed && pushCount > 0 && answeredCount < requiredAnswered;
    // next_keys/remaining_in_chunk are the chunk as presented (at most 5).
    // remaining_to_ungate is the true shortfall: pushes are cumulative, so
    // a user who was pushed again before finishing the previous chunk owes
    // more than the 5 currently shown, presented 5 at a time.
    const remainingToUngate = chunkGate ? requiredAnswered - answeredCount : 0;
    const chunk = { push_count: pushCount, pushed_at: row.survey_chunk_pushed_at || null, chunk_size: 5, gate: chunkGate, answered_count: answeredCount, required_answered: requiredAnswered, total_questions: totalQuestions, next_keys: chunkGate ? missing.slice(0, Math.min(5, remainingToUngate)) : [], remaining_in_chunk: Math.min(5, remainingToUngate), remaining_to_ungate: remainingToUngate };

    return res.json({
      success: true,
      data: {
        required: !exempt,
        exempt,
        user_type: req.user.user_type,
        survey_type: req.user.user_type === 'landlord' ? 'landlord' : 'tenant',
        part_a_done: Boolean(
          row.survey_part_a_completed_at || (response && response.part_a_completed_at)
        ),
        completed: Boolean(row.survey_completed_at || (response && response.completed_at)),
        response_id: response ? response.id : null,
        survey_version: survey.SURVEY_VERSION,
        chunk,
        created_at: row.created_at,
      },
    });
  } catch (error) {
    req.logger.error('Survey status error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load survey status' });
  }
};

exports.startSurvey = async (req, res) => {
  try {
    await ensureSchema();

    const userResult = await db.query(
      `SELECT user_type, survey_completed_at, survey_exempt, preferred_state_id, preferred_lga_name
       FROM users WHERE id = $1`,
      [req.user.id]
    );
    const user = userResult.rows[0];
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const surveyType = user.user_type === 'landlord' ? 'landlord' : 'tenant';

    const existing = await db.query(
      `SELECT * FROM survey_responses
       WHERE user_id = $1 AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION}
       ORDER BY id DESC LIMIT 1`,
      [req.user.id]
    );
    if (existing.rows.length && existing.rows[0].completed_at) {
      return res.json({
        success: true,
        data: { response: existing.rows[0], already_completed: true },
      });
    }

    if (existing.rows.length) {
      return res.json({
        success: true,
        data: { response: existing.rows[0], already_completed: false },
      });
    }

    const insert = await db.query(
      `INSERT INTO survey_responses
         (survey_type, survey_version, user_id, respondent_code, source,
          state_id, lga_name)
       VALUES ($1, $2, $3, $4, 'online', $5, $6)
       RETURNING *`,
      [
        surveyType,
        survey.SURVEY_VERSION,
        req.user.id,
        generateRespondentCode(),
        user.preferred_state_id || null,
        user.preferred_lga_name || null,
      ]
    );

    return res.status(201).json({ success: true, data: { response: insert.rows[0] } });
  } catch (error) {
    req.logger.error('Survey start error:', error);
    return res.status(500).json({ success: false, message: 'Failed to start survey' });
  }
};

// Public draft: save progress anonymously with a resume token (no login).
exports.savePublicDraft = async (req, res) => {
  try {
    const { survey_type, answers, consent_flags, resume_token, contact, agent } = req.body;
    const type = String(survey_type || 'tenant').toLowerCase();
    if (!survey.getQuestionnaire(type)) return res.status(400).json({success:false,message:'Unknown survey type'});
    if (resume_token && !/^[A-Za-z0-9_-]{24,64}$/.test(String(resume_token))) return res.status(400).json({success:false,message:'Invalid survey resume token'});
    const safeAnswers = normalizeAnswers(type, answers);
    const gate = await enforceLocationGate(req, req.body || {});
    if (!gate.allowed) return res.status(403).json({success:false,code:'LOCATION_BLOCKED',message:LOCATION_REASONS[gate.reason] || 'Survey unavailable at this location'});
    const token = String(resume_token || '') || generateResumeToken();
    const person = surveyContact(contact);
    const flags = {...(consent_flags || {})};
    if (typeof contact?.no_email === 'boolean') flags.contact_no_email = contact.no_email;
    const agentUser = req.user?.user_type === 'marketing_agent' ? req.user : null;
    const agentName = String(agent?.name || agentUser?.full_name || '').trim().slice(0,200);
    const agentPhone = String(agent?.phone || agentUser?.phone || '').replace(/\s+/g,'').slice(0,30);
    const agentLga = String(agent?.lga || '').trim().slice(0,120);
    const agentLocation = String(agent?.location || '').trim().slice(0,255);
    let stateId = null;
    if (req.body.state_id || req.body.state_name) {
      const state = req.body.state_id
        ? await db.query('SELECT id FROM states WHERE id=$1', [Number(req.body.state_id) || null])
        : await db.query('SELECT id FROM states WHERE LOWER(TRIM(state_name))=LOWER(TRIM($1)) LIMIT 1', [String(req.body.state_name).trim()]);
      stateId = state.rows[0]?.id || null;
    }
    const lgaName = String(req.body.lga_name || '').trim().slice(0,120);
    const existing = await db.query('SELECT id,survey_type,survey_version,completed_at,superseded_at,user_id FROM survey_responses WHERE resume_token=$1', [token]);
    const row = existing.rows[0];
    if (row && (row.completed_at || row.superseded_at || row.survey_version!==survey.SURVEY_VERSION || row.survey_type!==type)) return res.status(409).json({success:false,message:'This survey draft can no longer be changed.'});
    if (row?.user_id && Number(row.user_id)!==Number(req.user?.id)) return res.status(403).json({success:false,message:'Sign in to continue this linked survey.'});
    if (row) {
      await db.query(
        `UPDATE survey_responses SET answers=COALESCE(answers,'{}'::jsonb)||$2::jsonb, consent_flags=COALESCE(consent_flags,'{}'::jsonb)||$3::jsonb,
         agent_user_id=COALESCE(agent_user_id,$4), agent_name=COALESCE(NULLIF($5,''),agent_name), agent_phone=COALESCE(NULLIF($6,''),agent_phone),
         agent_lga=COALESCE(NULLIF($7,''),agent_lga), agent_location=COALESCE(NULLIF($8,''),agent_location),
         respondent_name=COALESCE(NULLIF($9,''),respondent_name),respondent_phone=COALESCE(NULLIF($10,''),respondent_phone),
         respondent_email=CASE WHEN $12::boolean=FALSE THEN NULL ELSE COALESCE(NULLIF($11,''),respondent_email) END,
         has_email=COALESCE($12::boolean,has_email),respondent_location=COALESCE(NULLIF($13,''),respondent_location),
         respondent_state_of_origin=COALESCE(NULLIF($14,''),respondent_state_of_origin),state_id=COALESCE($15,state_id),lga_name=COALESCE(NULLIF($16,''),lga_name),updated_at=CURRENT_TIMESTAMP
         WHERE id=$1 AND completed_at IS NULL AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION}`,
        [row.id,JSON.stringify(safeAnswers),JSON.stringify(flags),agentUser?.id||null,agentName,agentPhone,agentLga,agentLocation,person.name,person.phone,person.email,person.hasEmail,person.location,person.origin,stateId,lgaName]);
      return res.json({success:true,data:{resume_token:token,draft:true}});
    }
    await db.query(
      `INSERT INTO survey_responses(survey_type,survey_version,respondent_code,source,resume_token,consent_flags,answers,agent_user_id,agent_name,agent_phone,agent_lga,agent_location,respondent_name,respondent_phone,respondent_email,has_email,respondent_location,respondent_state_of_origin,state_id,lga_name)
       VALUES($1,$2,$3,'public_link',$4,$5,$6,$7,$8,$9,$10,$11,NULLIF($12,''),NULLIF($13,''),NULLIF($14,''),COALESCE($15::boolean,TRUE),NULLIF($16,''),NULLIF($17,''),$18,NULLIF($19,''))`,
      [type,survey.SURVEY_VERSION,generateRespondentCode(),token,JSON.stringify(flags),JSON.stringify(safeAnswers),agentUser?.id||null,agentName,agentPhone,agentLga,agentLocation,person.name,person.phone,person.email,person.hasEmail,person.location,person.origin,stateId,lgaName]);
    return res.status(201).json({success:true,data:{resume_token:token,draft:true}});
  } catch (error) {
    req.logger?.error?.('Public survey draft error:', {code:error.code||'DRAFT_SAVE_FAILED'});
    return res.status(500).json({success:false,message:'Failed to save survey draft'});
  }
};

// Resume an anonymous draft by token.
exports.resumeSurvey = async (req, res) => {
  try {
    const token = String(req.query.token || req.body?.token || '').trim();

    if (!token) {
      return res.status(400).json({ success: false, message: 'resume token is required' });
    }

    // #6 The gate also applies when resuming: VPN/foreign IPs are blocked and,
    // when the device reports its state + LGA, it must still be enabled.
    const flagMap = await require('../config/middleware/featureFlags').getFeatureFlagsMap();
    if (flagMap.survey_location_gate === true) {
      const verdicts = await getIpVerdictsFor(req);
      if (ipIsForeignOrVpn(verdicts)) {
        const vpnFlagged = verdicts.some((v) => v.proxy || v.hosting || v.vpn);
        return res.status(403).json({
          success: false,
          code: 'LOCATION_BLOCKED',
          message: vpnFlagged ? LOCATION_REASONS.vpn_detected : LOCATION_REASONS.outside_nigeria,
        });
      }
      const qState = String(req.query.state || req.query.state_name || '').trim();
      const qLga = String(req.query.lga || req.query.lga_name || '').trim();
      if (qLga) {
        const config = await getSurveyLocationConfig();
        if (!isAllowedSurveyLocation(config, qState, qLga)) {
          return res.status(403).json({
            success: false,
            code: 'LOCATION_BLOCKED',
            message: LOCATION_REASONS.lga_not_allowed,
          });
        }
      }
    }

    const result = await db.query(
      `SELECT id, survey_type, survey_version, respondent_code, source,
              answers, consent_flags, completed_at, superseded_at,
              respondent_name,respondent_phone,respondent_email,respondent_location,respondent_state_of_origin,has_email
       FROM survey_responses
       WHERE resume_token = $1
       LIMIT 1`,
      [token]
    );

    if (result.rows.length === 0 || result.rows[0].superseded_at || result.rows[0].survey_version!==survey.SURVEY_VERSION) {
      return res.status(404).json({ success: false, message: 'Draft not found or expired' });
    }

    const row = result.rows[0];
    return res.json({
      success: true,
      data: {
        response_id: row.id,
        survey_type: row.survey_type,
        survey_version: row.survey_version,
        contact: {name:row.respondent_name || "",phone:row.respondent_phone || "",email:row.respondent_email || "",location:row.respondent_location || "",state_of_origin:row.respondent_state_of_origin || "",no_email:row.has_email===false},
        answers: row.answers || {},
        consent_flags: row.consent_flags || {},
        completed: Boolean(row.completed_at),
      },
    });
  } catch (error) {
    req.logger.error('Survey resume error:', error);
    return res.status(500).json({ success: false, message: 'Failed to resume survey' });
  }
};

// Link an anonymous draft to the logged-in user (no re-survey on registration).
exports.claimSurveyDraft = async (req, res) => {
  try {
    const token = String(req.body?.resume_token || '').trim();
    if (!token) {
      return res.status(400).json({ success: false, message: 'resume_token is required' });
    }

    const result = await db.query(
      `UPDATE survey_responses
       SET user_id = $1,
           source = CASE WHEN source = 'public_link' THEN 'online' ELSE source END
       WHERE resume_token = $2
         AND user_id IS NULL
         AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION}
       RETURNING id, survey_type, part_a_completed_at, completed_at, answers, consent_flags`,
      [req.user.id, token]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Draft not found or already claimed' });
    }

    const row = result.rows[0];
    if (row.completed_at) {
      await db.query(
        `UPDATE users
         SET survey_part_a_completed_at = COALESCE(survey_part_a_completed_at, CURRENT_TIMESTAMP),
             survey_completed_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [req.user.id]
      );
    } else if (row.part_a_completed_at) {
      await db.query(
        `UPDATE users SET survey_part_a_completed_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [req.user.id]
      );
    }

    return res.json({
      success: true,
      data: {
        response_id: row.id,
        survey_type: row.survey_type,
        answers: row.answers || {},
        consent_flags: row.consent_flags || {},
        completed: Boolean(row.completed_at),
      },
    });
  } catch (error) {
    req.logger.error('Survey claim error:', error);
    return res.status(500).json({ success: false, message: 'Failed to claim survey' });
  }
};

// Restart a survey: supersede the old record (never analysed again) and start fresh.
exports.restartSurvey = async (req, res) => {
  try {
    await ensureSchema();
    const { response_id } = req.body;

    const ownership = await db.query(
      `SELECT * FROM survey_responses WHERE id = $1 AND user_id = $2 AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION}`,
      [response_id, req.user.id]
    );
    if (ownership.rows.length === 0) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    await db.query(
      `UPDATE survey_responses SET superseded_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [response_id]
    );
    // Reset the chunk push count too: pushes were against the superseded
    // record, and a fresh start must not inherit a gate of push_count * 5
    // (which, after several pushes, can be the whole survey) before the
    // super admin pushes again.
    await db.query(
      `UPDATE users
          SET survey_part_a_completed_at = NULL,
              survey_completed_at = NULL,
              survey_chunk_push_count = 0,
              survey_chunk_pushed_at = NULL
        WHERE id = $1`,
      [req.user.id]
    );

    const userResult = await db.query(
      `SELECT user_type, preferred_state_id, preferred_lga_name FROM users WHERE id = $1`,
      [req.user.id]
    );
    const user = userResult.rows[0];
    const surveyType = user.user_type === 'landlord' ? 'landlord' : 'tenant';

    const insert = await db.query(
      `INSERT INTO survey_responses
         (survey_type, survey_version, user_id, respondent_code, source,
          state_id, lga_name)
       VALUES ($1, $2, $3, $4, 'online', $5, $6)
       RETURNING *`,
      [
        surveyType,
        survey.SURVEY_VERSION,
        req.user.id,
        generateRespondentCode(),
        user.preferred_state_id || null,
        user.preferred_lga_name || null,
      ]
    );

    return res.json({ success: true, data: { response: insert.rows[0] } });
  } catch (error) {
    req.logger.error('Survey restart error:', error);
    return res.status(500).json({ success: false, message: 'Failed to restart survey' });
  }
};

exports.saveSurvey = async (req, res) => {
  try {
    const { response_id, answers, consent_flags } = req.body;

    if (!response_id) {
      return res.status(400).json({ success: false, message: 'response_id is required' });
    }

    const ownership = await db.query(
      `SELECT id FROM survey_responses WHERE id = $1 AND user_id = $2 AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION}`,
      [response_id, req.user.id]
    );
    if (ownership.rows.length === 0) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const merged = await db.query(
      `UPDATE survey_responses
       SET answers = answers || $2::jsonb,
           consent_flags = consent_flags || $3::jsonb,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [response_id, JSON.stringify(answers || {}), JSON.stringify(consent_flags || {})]
    );

    return res.json({ success: true, data: { response: merged.rows[0] } });
  } catch (error) {
    req.logger.error('Survey save error:', error);
    return res.status(500).json({ success: false, message: 'Failed to save survey' });
  }
};

exports.completePartA = async (req, res) => {
  try {
    const { response_id } = req.body;

    const ownership = await db.query(
      `SELECT * FROM survey_responses WHERE id = $1 AND user_id = $2 AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION}`,
      [response_id, req.user.id]
    );
    if (ownership.rows.length === 0) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const response = ownership.rows[0];
    const complete = survey.isPartAComplete(
      response.survey_type,
      response.answers || {},
      response.consent_flags || {}
    );

    if (!complete) {
      return res.status(400).json({
        success: false,
        code: 'PART_A_INCOMPLETE',
        message: 'Please answer the required questions to continue',
      });
    }

    const screenedOut=survey.isScreenedOut(response.survey_type,response.answers||{});
    await db.query(
      `UPDATE survey_responses
       SET part_a_completed_at = CURRENT_TIMESTAMP, completed_at=CASE WHEN $2 THEN CURRENT_TIMESTAMP ELSE completed_at END, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [response_id,screenedOut]
    );
    await db.query(
      `UPDATE users SET survey_part_a_completed_at = CURRENT_TIMESTAMP, survey_completed_at=CASE WHEN $2 THEN CURRENT_TIMESTAMP ELSE survey_completed_at END WHERE id = $1`,
      [req.user.id,screenedOut]
    );

    return res.json({ success: true, message: 'Survey part A completed' });
  } catch (error) {
    req.logger.error('Survey part A completion error:', error);
    return res.status(500).json({ success: false, message: 'Failed to complete survey section' });
  }
};

exports.completeSurvey = async (req, res) => {
  try {
    const { response_id, time_spent_seconds } = req.body;

    const ownership = await db.query(
      `SELECT * FROM survey_responses WHERE id = $1 AND user_id = $2 AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION}`,
      [response_id, req.user.id]
    );
    if (ownership.rows.length === 0) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const response = ownership.rows[0];

    // Consent-screened-out respondents count as completed (no forced answers).
    const consentQuestions = survey
      .getPartAQuestions(response.survey_type)
      .filter((q) => q.analysis === 'consent');
    const screenedOut = consentQuestions.some(
      (q) => response.answers?.[q.key] && q.endsOn && response.answers[q.key] === q.endsOn
    );

    if (!screenedOut && !survey.isPartAComplete(response.survey_type, response.answers || {}, {})) {
      return res.status(400).json({
        success: false,
        code: 'PART_A_INCOMPLETE',
        message: 'Please answer the required questions to continue',
      });
    }

    const missing = survey.getMissingQuestions(response.survey_type,response.answers||{});
    if(missing.length) return res.status(400).json({success:false,code:'SURVEY_INCOMPLETE',message:'Please answer all required questions, including three features where requested.',missing_fields:missing});

    await db.query(
      `UPDATE survey_responses
       SET completed_at = CURRENT_TIMESTAMP,
           part_a_completed_at = COALESCE(part_a_completed_at, CURRENT_TIMESTAMP),
           time_spent_seconds = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [response_id, Math.max(0, Number(time_spent_seconds) || 0)]
    );
    await db.query(
      `UPDATE users
       SET survey_part_a_completed_at = COALESCE(survey_part_a_completed_at, CURRENT_TIMESTAMP),
           survey_completed_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [req.user.id]
    );

    return res.json({ success: true, message: 'Survey completed. Thank you!' });
  } catch (error) {
    req.logger.error('Survey completion error:', error);
    return res.status(500).json({ success: false, message: 'Failed to complete survey' });
  }
};

exports.getSurveyDefinition = async (req, res) => {
  try {
    const type = String(req.query.type || 'tenant').toLowerCase();
    const lang = String(req.query.lang || 'en').toLowerCase();

    const questionnaire = survey.getQuestionnaire(type);
    if (!questionnaire) {
      return res.status(404).json({ success: false, message: 'Unknown survey type' });
    }

    const localize = (obj) => {
      if (!obj || typeof obj !== 'object') return obj;
      return obj[lang] || obj.en || '';
    };

    const copy = require('../config/survey/context')[lang] || require('../config/survey/context').en;
    const featureKeys=questionnaire.questions.find(q=>q.type==='rank').rankSource;
    const featureList=featureKeys.map((key,index)=>(index+1)+'. '+localize(survey.getQuestionByKey(type,key).prompt)).join('\n');
    const questionPrompt=question=>{
      const prompt=localize(question.prompt);
      if(question.type==='likert')return (question.analysis==='feature'?copy.importance:copy.agreement)+'\n\n'+prompt;
      if(['T7.1','T7.2','T7.17','L8.1','L8.2','L8.18'].includes(question.key))return copy[type]+'\n\n'+prompt;
      if(['T7.16','L8.17'].includes(question.key))return prompt+'\n\n'+featureList;
      return prompt;
    };
    const questions = questionnaire.questions.map((question) => ({
      key: question.key,
      section: question.section,
      part: question.part,
      type: question.type,
      required: question.required !== false,
      minSeconds: question.minSeconds || 0,
      endsOn: question.endsOn || null,
      minPicks: question.minPicks || null,
      maxPicks: question.maxPicks || null,
      rankSource: question.rankSource || null,
      analysis: question.analysis || null,
      prompt: questionPrompt(question),
      options: question.type==='rank' ? question.rankSource.map(key=>({v:key,label:localize(survey.getQuestionByKey(type,key).prompt)})) : question.options
        ? question.options.map((option) => ({
            v: option.v,
            label: question.labels?.[option.v] ? localize(question.labels[option.v]) : localize(option),
          }))
        : null,
      labels: question.labels
        ? Object.fromEntries(
            Object.entries(question.labels).map(([value, labelObj]) => [
              value,
              localize(labelObj),
            ])
          )
        : null,
    }));

    return res.json({
      success: true,
      data: {
        type,
        survey_type_label: type === 'landlord' ? 'Landlord' : 'Tenant',
        version: survey.SURVEY_VERSION,
        notice: (require('../config/survey/context')[lang] || require('../config/survey/context').en).notice,
        part_a_sections: survey.PART_A_KEYS[type],
        sections: questionnaire.sections,
        questions,
      },
    });
  } catch (error) {
    req.logger.error('Survey definition error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load survey' });
  }
};

exports.submitPublicSurvey = async (req, res) => {
  try {
    const { survey_type, answers, consent_flags, state_id, lga_name, contact, resume_token, agent } = req.body;

    const type = String(survey_type || 'tenant').toLowerCase();
    if (!survey.getQuestionnaire(type)) {
      return res.status(400).json({ success: false, message: 'Unknown survey type' });
    }

    const safeAnswers = normalizeAnswers(type, answers);
    const clientRequestId = String(req.body?.client_request_id || '').slice(0, 64) || null;
    const forceDuplicate = req.body?.force === true;

    // Agent attribution (marketing agents conduct surveys via the public page)
    const agentUser = req.user?.user_type === 'marketing_agent' ? req.user : null;
    const agentName = String(agent?.name || agentUser?.full_name || '').trim().slice(0, 200);
    const agentPhone = String(agent?.phone || agentUser?.phone || '').replace(/\s+/g, '').slice(0, 30);
    const agentLga = String(agent?.lga || '').trim().slice(0, 120);
    const agentLocation = String(agent?.location || '').trim().slice(0, 255);
    const agentMode = String(agent?.admin_mode || (agentUser ? 'face_to_face' : '') || '').trim().slice(0, 20) || null;

    // Contact capture: name + phone required for public/paper respondents;
    // email optional with an explicit "no email" choice.
    const contactName = String(contact?.name || '').trim().slice(0, 200);
    const contactPhone = String(contact?.phone || '').replace(/\s+/g, '').slice(0, 30);
    const contactEmail = String(contact?.email || '').trim().toLowerCase().slice(0, 255);
    const contactLocation = String(contact?.location || '').trim().slice(0, 255);
    const contactStateOfOrigin = String(contact?.state_of_origin || '').trim().slice(0, 120);
    // Email is mandatory for the general public; marketing agents (who do the
    // survey face-to-face / on paper) may leave it off.
    const emailOptionalForAgent = Boolean(agentUser);
    const hasEmail = Boolean(contactEmail);

    if (!contactName || !contactPhone) {
      return res.status(400).json({
        success: false,
        code: 'CONTACT_REQUIRED',
        message: 'Respondent name and phone number are required',
      });
    }
    if (!emailOptionalForAgent && !hasEmail) {
      return res.status(400).json({
        success: false,
        code: 'EMAIL_REQUIRED',
        message: 'An email address is required to take this survey',
      });
    }

    // Location/VPN gate â€” enforced on final submission too.
    const gate = await enforceLocationGate(req, req.body || {});
    if (!gate.allowed) {
      return res.status(403).json({
        success: false,
        code: 'LOCATION_BLOCKED',
        message: LOCATION_REASONS[gate.reason] || 'Survey unavailable at this location',
      });
    }

    // Idempotency: a re-sent submission (same client_request_id) must not
    // create a second completed row.
    if (clientRequestId) {
      const sent = await db.query(
        `SELECT id, respondent_code FROM survey_responses
         WHERE client_request_id = $1 AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION}
         LIMIT 1`,
        [clientRequestId]
      );
      if (sent.rows.length) {
        return res.status(200).json({
          success: true,
          message: 'Survey already submitted.',
          data: { respondent_code: sent.rows[0].respondent_code },
        });
      }
    }

    // #7 Double-entry guard: the same phone recently completed this survey
    // (paper/agent re-entry included) unless the operator explicitly forces it.
    if (!forceDuplicate) {
      const recent = await findRecentCompletedRespondent(type, contactPhone, contactName, contactStateOfOrigin);
      if (recent) {
        return res.status(409).json({
          success: false,
          code: 'DUPLICATE_RESPONDENT',
          message: 'A survey from this number was already recorded recently.',
          data: { respondent_code: recent.respondent_code, id: recent.id },
        });
      }
    }

    const screenedOut = survey
      .getPartAQuestions(type)
      .filter((q) => q.analysis === 'consent')
      .some((q) => answers?.[q.key] && q.endsOn && answers[q.key] === q.endsOn);

    if (!screenedOut && !survey.isPartAComplete(type, answers || {}, {})) {
      return res.status(400).json({
        success: false,
        code: 'PART_A_INCOMPLETE',
        message: 'Please answer the required questions',
      });
    }

    const missing = survey.getMissingQuestions(type,safeAnswers);
    if(missing.length) return res.status(400).json({success:false,code:'SURVEY_INCOMPLETE',message:'Please answer all required questions, including three features where requested.',missing_fields:missing});

    // Resume-token submission completes the existing draft instead of duplicating.
    const token = String(resume_token || '').trim();
    if (token) {
      const draft = await db.query(
        `SELECT id FROM survey_responses WHERE resume_token = $1 AND completed_at IS NULL AND superseded_at IS NULL AND survey_version = ${survey.SURVEY_VERSION}`,
        [token]
      );
      if (!draft.rows.length) return res.status(409).json({success:false,code:'SURVEY_RESTART_REQUIRED',message:'This survey round has changed. Reload and start a new response.'});
      if (draft.rows.length) {
        await db.query(
          `UPDATE survey_responses
           SET consent_flags = consent_flags || $2::jsonb,
               answers = answers || $3::jsonb,
               completed_at = CURRENT_TIMESTAMP,
               part_a_completed_at = COALESCE(part_a_completed_at, CURRENT_TIMESTAMP),
               time_spent_seconds = $4,
               respondent_name = COALESCE(NULLIF($5, ''), respondent_name),
               respondent_phone = COALESCE(NULLIF($6, ''), respondent_phone),
               respondent_email = COALESCE($7, respondent_email),
               has_email = COALESCE($8, has_email),
               respondent_location = COALESCE(NULLIF($9, ''), respondent_location),
               respondent_state_of_origin = COALESCE(NULLIF($10, ''), respondent_state_of_origin),
               agent_user_id = COALESCE(agent_user_id, $11),
               agent_name = COALESCE(NULLIF($12, ''), agent_name),
               agent_phone = COALESCE(NULLIF($13, ''), agent_phone),
               agent_lga = COALESCE(NULLIF($14, ''), agent_lga),
               agent_location = COALESCE(NULLIF($15, ''), agent_location),
           admin_mode = COALESCE(NULLIF($16, ''), admin_mode),
           client_request_id = COALESCE(client_request_id, $17),
           updated_at = CURRENT_TIMESTAMP
           WHERE id = $1
           RETURNING id, respondent_code`,
          [
            draft.rows[0].id,
            JSON.stringify(consent_flags || {}),
            JSON.stringify(safeAnswers),
            Math.max(0, Number(req.body.time_spent_seconds) || 0),
            contactName,
            contactPhone,
            contactEmail || null,
            hasEmail,
            contactLocation || null,
            contactStateOfOrigin || null,
            agentUser ? agentUser.id : null,
            agentName,
            agentPhone,
            agentLga,
            agentLocation,
            agentMode,
            clientRequestId,
          ]
        );
        return res.status(200).json({
          success: true,
          message: 'Survey submitted. Thank you for your time!',
          data: { respondent_code: draft.rows[0].respondent_code },
        });
      }
    }

    const insert = await db.query(
      `INSERT INTO survey_responses
         (survey_type, survey_version, respondent_code, source,
          consent_flags, answers, state_id, lga_name, completed_at,
          respondent_name, respondent_phone, respondent_email,
          respondent_location, respondent_state_of_origin, has_email,
          agent_user_id, agent_name, agent_phone, agent_lga, agent_location, admin_mode,
          client_request_id)
       VALUES ($1, $2, $3, 'public_link', $4, $5, $6, $7, CURRENT_TIMESTAMP,
               $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
       RETURNING id, respondent_code`,
      [
        type,
        survey.SURVEY_VERSION,
        generateRespondentCode(),
        JSON.stringify(consent_flags || {}),
        JSON.stringify(safeAnswers),
        state_id || null,
        lga_name ? String(lga_name).trim().slice(0, 120) : null,
        contactName,
        contactPhone,
        contactEmail || null,
        contactLocation || null,
        contactStateOfOrigin || null,
        hasEmail,
        agentUser ? agentUser.id : null,
        agentName || null,
        agentPhone || null,
        agentLga || null,
        agentLocation || null,
        agentMode,
        clientRequestId,
      ]
    );

    return res.status(201).json({
      success: true,
      message: 'Survey submitted. Thank you for your time!',
      data: { respondent_code: insert.rows[0].respondent_code },
    });
  } catch (error) {
    req.logger.error('Public survey submit error:', error);
    return res.status(500).json({ success: false, message: 'Failed to submit survey' });
  }
};
