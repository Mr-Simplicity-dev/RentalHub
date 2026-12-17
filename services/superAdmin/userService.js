const db = require('../../config/middleware/database');
const logger = require('../../config/utils/logger');
const { decryptNIN } = require('../../config/utils/ninEncryption');
const jwt = require('jsonwebtoken');
const {
  setAuthCookies,
  shouldReturnTokenInBody,
} = require('../../config/utils/authCookies');
const {
  getAdminOperationActorName,
  ensureVerificationAuditSchema,
  ensureUserSuspensionSchema,
  ensureAdminAccountOperationSchema,
  ensureIdentityVerificationOperationSchema,
  createAdminAccountOperation,
  createIdentityVerificationOperation,
  buildDeletedEmail,
  buildDeletedUniqueValue,
  logAction,
  getDashboardPathForRole,
  USER_VERIFICATION_STATUS_EXPR,
} = require('./schemaHelpers');

// ================= USERS =================



// GET /api/super/users

const getAllUsers = async (req, res) => {
    const log = req.logger || logger;
    try {
      // Best-effort schema ensures: a DDL failure must never break listing.
      for (const ensure of [ensureVerificationAuditSchema, ensureAdminAccountOperationSchema]) {
        try { await ensure(); } catch (e) { log.error('getAllUsers schema ensure failed', { code: e.code, message: e.message }); }
      }

      const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 160) : '';
      const rawId = /^(?:#\s*)?([1-9]\d{0,18})$/.exec(search)?.[1];
      const accountId = rawId && BigInt(rawId) <= 9223372036854775807n ? rawId : null;

      // Introspect actual columns so missing migrations degrade to NULLs
      // instead of 500-ing the whole Users page.
      const { rows: colRows } = await db.query(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name IN ('users','properties','authentication_sessions','admin_account_operations')`
      );
      const cols = {};
      for (const r of colRows) (cols[r.table_name] ||= new Set()).add(r.column_name);
      const ucol = (name, alias = name, fallback = 'NULL') =>
        cols.users?.has(name) ? `u.${name} AS ${alias}` : `${fallback} AS ${alias}`;
      const hasSessions = cols.authentication_sessions?.has('last_used_at') && cols.authentication_sessions?.has('user_id');
      const hasOperations = cols.admin_account_operations?.has('admin_user_id');
      const hasProperties = Boolean(cols.properties);
      const hasVerifiedBy = cols.users?.has('identity_verified_by');
      const { rows: fnRows } = await db.query(
        `SELECT to_regprocedure('public.rentalhub_phone_key(text)') AS fn`
      ).catch(() => ({ rows: [{}] }));
      const hasPhoneKey = Boolean(fnRows[0]?.fn);

      const params = [];
      let searchPredicate = '';
      if (search) {
        params.push('%' + search + '%');
        const parts = ['u.full_name ILIKE $1', 'u.email ILIKE $1'];
        if (cols.users?.has('phone')) parts.push('u.phone ILIKE $1');
        if (hasPhoneKey && cols.users?.has('phone')) {
          params.push(search);
          parts.push(`(rentalhub_phone_key($${params.length}) <> '' AND rentalhub_phone_key(u.phone) = rentalhub_phone_key($${params.length}))`);
        }
        if (accountId) { params.push(accountId); parts.push(`u.id = $${params.length}::bigint`); }
        searchPredicate = `AND (${parts.join(' OR ')})`;
      }

      const { rows } = await db.query(
        `SELECT
           u.id, u.full_name, u.email,
           ${ucol('phone')}, ${ucol('user_type')},
           ${ucol('identity_verified', 'identity_verified', 'FALSE')},
           ${ucol('identity_verified_at')},
           ${ucol('is_active', 'is_active', 'TRUE')},
           u.created_at,
           ${ucol('email_verified', 'email_verified', 'FALSE')},
           ${ucol('phone_verified', 'phone_verified', 'FALSE')},
           ${ucol('nin_verified', 'nin_verified', 'FALSE')},
           ${ucol('nin')}, ${ucol('passport_photo_url')},
           ${(() => { const picCols = ['profile_picture_url','avatar_url','profile_image_url','photo_url','passport_photo_url'].filter(n => cols.users?.has(n)); return picCols.length ? `COALESCE(${picCols.map(n => `NULLIF(u.${n}, '')`).join(', ')}) AS profile_picture_url` : 'NULL AS profile_picture_url'; })()},
           ${ucol('identity_document_type')},
           ${ucol('international_passport_number')},
           ${hasVerifiedBy ? `${USER_VERIFICATION_STATUS_EXPR} AS identity_verification_status` : ucol('identity_verification_status')},
           ${ucol('approval_status')},
           ${hasVerifiedBy ? 'v.full_name AS identity_verified_by_name' : 'NULL AS identity_verified_by_name'},
           ${hasVerifiedBy ? 'COALESCE(vc.total_verified, 0)::INT AS credentials_verified_count' : '0 AS credentials_verified_count'},
           ${hasProperties && cols.properties.has('landlord_id') ? 'COALESCE(pc.properties_count, 0)::INT AS properties_count' : '0 AS properties_count'},
           ${hasProperties ? '(SELECT COUNT(*) FROM properties)::INT AS total_properties_count' : '0 AS total_properties_count'},
           ${hasSessions ? 'la.last_active_at' : 'NULL::timestamptz AS last_active_at'},
           ${hasOperations ? "COALESCE(ops.operations, '[]'::json) AS account_operations" : "'[]'::json AS account_operations"}
         FROM users u
         ${hasVerifiedBy ? 'LEFT JOIN users v ON v.id = u.identity_verified_by' : ''}
         ${hasVerifiedBy ? `LEFT JOIN LATERAL (
           SELECT COUNT(*) AS total_verified FROM users uv WHERE uv.identity_verified_by = u.id
         ) vc ON TRUE` : ''}
         ${hasProperties && cols.properties.has('landlord_id') ? `LEFT JOIN LATERAL (
           SELECT COUNT(*) AS properties_count FROM properties WHERE landlord_id = u.id
         ) pc ON TRUE` : ''}
         ${hasSessions ? `LEFT JOIN LATERAL (
           SELECT MAX(last_used_at) AS last_active_at FROM authentication_sessions WHERE user_id = u.id
         ) la ON TRUE` : ''}
         ${hasOperations ? `LEFT JOIN LATERAL (
           SELECT json_agg(row_to_json(operation_rows) ORDER BY operation_rows.created_at DESC, operation_rows.id DESC) AS operations
           FROM (
             SELECT id, actor_id, actor_name, event_type, note, metadata, created_at
             FROM admin_account_operations
             WHERE admin_user_id = u.id
             ORDER BY created_at DESC, id DESC
             LIMIT 3
           ) operation_rows
         ) ops ON TRUE` : ''}
         WHERE ${cols.users?.has('deleted_at') ? 'u.deleted_at IS NULL' : 'TRUE'}
           ${searchPredicate}
         ORDER BY u.created_at DESC`,
        params
      );

      const { maskCredentialValue } = require('../../config/utils/credentialRevalidation');
      for (const row of rows) {
        if (row.nin) {
          try { row.nin = maskCredentialValue(decryptNIN(row.nin)); }
          catch (e) { log.error('getAllUsers NIN decrypt failed', { userId: row.id, message: e.message }); row.nin = null; }
        }
      }

      res.json({ success: true, users: rows });
    } catch (err) {
      log.error('getAllUsers failed', { code: err.code, message: err.message, detail: err.detail, hint: err.hint, stack: err.stack });
      // Last-resort minimal listing so the page still loads.
      try {
        const { rows } = await db.query(
          `SELECT id, full_name, email, user_type, is_active, created_at FROM users ORDER BY created_at DESC`
        );
        return res.json({ success: true, users: rows, degraded: true });
      } catch (fallbackErr) {
        log.error('getAllUsers fallback failed', { code: fallbackErr.code, message: fallbackErr.message });
        return res.status(500).json({ success: false, message: 'Failed to load users', error: fallbackErr.message, code: fallbackErr.code || null });
      }
    }
  };



const impersonateAdmin = async (req, res) => {

  try {

    const targetId = Number(req.params.id);

    if (!Number.isInteger(targetId) || targetId <= 0) {

      return res.status(400).json({ success: false, message: 'Invalid admin id' });

    }



    const { rows } = await db.query(

      `SELECT id, email, full_name, user_type, assigned_state, assigned_city,

              email_verified, phone_verified, identity_verified,

              identity_verification_status, subscription_active, subscription_expires_at,

              is_active, deleted_at, COALESCE(token_version, 1) AS token_version,
              COALESCE(approval_status, 'approved') AS approval_status
       FROM users

       WHERE id = $1

       LIMIT 1`,

      [targetId]

    );



    if (!rows.length) {

      return res.status(404).json({ success: false, message: 'Admin not found' });

    }



    const target = rows[0];

    const allowedRoles = new Set([

      'admin',

      'lga_admin',

      'lga_support_admin',

      'lga_financial_admin',

      'lga_transportation_admin',

      'state_transportation_admin',

      'super_transportation_admin',

      'lga_fumigation_admin',

      'state_fumigation_admin',

      'super_fumigation_admin',

      'state_admin',

      'state_financial_admin',

      'financial_admin',

      'super_financial_admin',

      'state_support_admin',

      'super_support_admin',

      'recruitment_admin',

      'fumigation_admin',

      'transportation_admin',

      'lawyer',

      'state_lawyer',

      'zonal_lawyer',

      'super_lawyer',

      'super_admin',

    ]);



    if (!allowedRoles.has(String(target.user_type || '').toLowerCase())) {

      return res.status(403).json({ success: false, message: 'Impersonation is not allowed for this role' });

    }



    if (target.deleted_at) {

      return res.status(403).json({ success: false, message: 'Cannot impersonate a deleted account' });

    }



    if (target.is_active === false) {

      return res.status(403).json({ success: false, message: 'Cannot impersonate a suspended account' });

    }



    if (target.approval_status === 'pending') {

      return res.status(403).json({ success: false, message: 'Cannot impersonate an account pending approval' });

    }



    const impersonationToken = jwt.sign(

      {

        userId: target.id,

        userType: target.user_type,
        tv: target.token_version,
        purpose: 'session',
        impersonation: true,
        impersonatedBy: req.user.id,

      },

      process.env.JWT_SECRET,

      { expiresIn: '15m' }

    );



    await logAction(req.user.id, `IMPERSONATE_ADMIN_${String(target.user_type || '').toUpperCase()}`, 'user', target.id);



    const csrfToken = require('../webAuthSessions').nativeRequest(req) ? setAuthCookies(res, impersonationToken, {

      maxAge: 15 * 60 * 1000,

    }) : null;

    const responseData = {

      user: {

        id: target.id,

        email: target.email,

        full_name: target.full_name,

        user_type: target.user_type,

        assigned_state: target.assigned_state,

        assigned_city: target.assigned_city,

        email_verified: target.email_verified,

        phone_verified: target.phone_verified,

        identity_verified: target.identity_verified,

        identity_verification_status: target.identity_verification_status,

        subscription_active: target.subscription_active,

        subscription_expires_at: target.subscription_expires_at,

      },

      csrf_token: csrfToken,

      redirect_path: getDashboardPathForRole(target.user_type),

    };



    const isNativeClient =
      String(
        req.headers?.['x-rentalhub-client'] ||
          req.headers?.['x-client-platform'] ||
          ''
      ).toLowerCase() === 'native';
    const usesBearerAuthentication =
      /^Bearer\s+\S+/i.test(String(req.headers?.authorization || ''));

    if (shouldReturnTokenInBody() || (isNativeClient && usesBearerAuthentication)) {
      responseData.token = impersonationToken;

    }



    if (!isNativeClient) {
      const data = await require('../authService').assistedRegistrationInternals.attachAuthSession(res,{...responseData,token:impersonationToken},{request:req,parentId:req.auth?.sid,maxAge:15*60*1000});
      return res.json({success:true,message:'Staff preview opened',data});
    }
    return res.json({

      success: true,

      message: `Now impersonating ${target.full_name}`,

      data: responseData,

    });

  } catch (error) {

    req.logger.error('Impersonation error:', error);

    return res.status(500).json({ success: false, message: 'Failed to impersonate admin' });

  }

};



// PATCH /api/super/users/:id/ban

const banUser = async (req, res) => {
  const { id } = req.params;

  try {
    await ensureUserSuspensionSchema();
    await ensureAdminAccountOperationSchema();

    const reason = String(req.body?.reason || '').trim();

    if (!reason) {
      return res.status(400).json({ message: 'A suspension reason is required' });
    }

    await db.query('BEGIN');

    const existingResult = await db.query(
      `SELECT id, full_name, email, user_type, assigned_state, assigned_city,
              is_active, account_suspended_reason, account_suspended_at
       FROM users
       WHERE id = $1
         AND user_type <> 'super_admin'
         AND deleted_at IS NULL
       FOR UPDATE`,
      [id]
    );

    if (!existingResult.rows.length) {
      await db.query('ROLLBACK');
      return res.status(404).json({ message: 'User not found or cannot be suspended' });
    }

    const existing = existingResult.rows[0];

    const updateResult = await db.query(
      `UPDATE users
       SET is_active = FALSE,
           account_suspended_reason = $2,
           account_suspended_at = NOW(),

           account_suspended_by = $3,

           updated_at = NOW()

       WHERE id = $1 AND user_type <> 'super_admin'`,
      [id, reason, req.user.id]
    );

    if (!updateResult.rowCount) {
      await db.query('ROLLBACK');
      return res.status(404).json({ message: 'User not found or cannot be suspended' });
    }

    await createAdminAccountOperation({
      adminUserId: Number(id),
      actorId: req.user.id,
      actorName: getAdminOperationActorName(req.user),
      eventType: 'admin_suspended',
      note: reason,
      adminSnapshot: existing,
      metadata: {
        old_is_active: existing.is_active,
        new_is_active: false,
      },
    });

    await db.query('COMMIT');
    await logAction(req.user.id, 'BAN_USER', 'user', id);

    res.json({ success: true, message: 'User banned' });
  } catch (err) {
    await db.query('ROLLBACK');
    req.logger.error(err);
    res.status(500).json({ message: 'Failed to ban user' });
  }
};



// PATCH /api/super/users/:id/unban

const unbanUser = async (req, res) => {

  const { id } = req.params;



  try {
    await ensureVerificationAuditSchema();
    await ensureIdentityVerificationOperationSchema();
    await ensureUserSuspensionSchema();
    await ensureAdminAccountOperationSchema();

    const reason = String(req.body?.reason || req.body?.note || '').trim() || null;

    await db.query('BEGIN');

    const existingResult = await db.query(
      `SELECT id, full_name, email, user_type, assigned_state, assigned_city,
              is_active, account_suspended_reason, account_suspended_at
       FROM users
       WHERE id = $1
         AND user_type <> 'super_admin'
         AND deleted_at IS NULL
       FOR UPDATE`,
      [id]
    );

    if (!existingResult.rows.length) {
      await db.query('ROLLBACK');
      return res.status(404).json({ message: 'User not found or cannot be unbanned' });
    }

    const existing = existingResult.rows[0];

    const result = await db.query(
      `UPDATE users
       SET is_active = TRUE,

           account_suspended_reason = NULL,

           account_suspended_at = NULL,

           account_suspended_by = NULL,

           updated_at = NOW()

       WHERE id = $1

         AND user_type <> 'super_admin'

         AND deleted_at IS NULL

       RETURNING id`,

      [id]
    );

    if (!result.rows.length) {
      await db.query('ROLLBACK');
      return res.status(404).json({ message: 'User not found or cannot be unbanned' });
    }

    await createAdminAccountOperation({
      adminUserId: Number(id),
      actorId: req.user.id,
      actorName: getAdminOperationActorName(req.user),
      eventType: 'admin_unsuspended',
      note: reason,
      adminSnapshot: existing,
      metadata: {
        old_is_active: existing.is_active,
        new_is_active: true,
        previous_suspension_reason: existing.account_suspended_reason,
      },
    });

    await db.query('COMMIT');
    await logAction(req.user.id, 'UNBAN_USER', 'user', id);

    res.json({ success: true, message: 'User unbanned' });
  } catch (err) {
    await db.query('ROLLBACK');
    req.logger.error(err);
    res.status(500).json({ message: 'Failed to unban user' });
  }
};



// DELETE /api/super/users/:id

const deleteUser = async (req, res) => {

  const { id } = req.params;



  try {
    await ensureVerificationAuditSchema();
    await ensureUserSuspensionSchema();
    await ensureAdminAccountOperationSchema();

    const reason = String(req.body?.reason || req.body?.delete_reason || '').trim();

    if (!reason) {
      return res.status(400).json({ message: 'A deletion reason is required' });
    }

    const existingResult = await db.query(
      `SELECT id, full_name, user_type, email, phone, nin, assigned_state, assigned_city,
              is_active, account_suspended_reason, account_suspended_at, created_at
       FROM users
       WHERE id = $1
         AND user_type <> 'super_admin'

         AND deleted_at IS NULL

       LIMIT 1`,

      [id]

    );



    if (!existingResult.rows.length) {

      return res.status(404).json({ message: 'User not found or cannot be deleted' });

    }


    const existingUser = existingResult.rows[0];
    await require('../identityPhotoService').eraseGallery(id);

    try {
      const hardDeleteResult = await db.query(
        `DELETE FROM users
         WHERE id = $1
           AND user_type <> 'super_admin'

         RETURNING id`,

        [id]

      );



      if (!hardDeleteResult.rows.length) {

        return res.status(404).json({ message: 'User not found or cannot be deleted' });
      }

      await createAdminAccountOperation({
        adminUserId: null,
        actorId: req.user.id,
        actorName: getAdminOperationActorName(req.user),
        eventType: 'admin_deleted',
        note: reason,
        adminSnapshot: existingUser,
        metadata: {
          delete_mode: 'hard_delete',
          deleted_user_id: Number(id),
        },
      });

      await logAction(req.user.id, 'DELETE_USER', 'user', id);


      return res.json({

        success: true,

        message: 'User deleted permanently',

      });

    } catch (deleteError) {

      if (deleteError.code !== '23503') {

        throw deleteError;

      }

    }


    const result = await db.query(
      `UPDATE users
       SET deleted_at = NOW(),

           is_active = FALSE,

           email = $2,

           phone = $3,

           nin = $4,

           account_suspended_reason = NULL,

           account_suspended_at = NULL,

           account_suspended_by = NULL,

           updated_at = NOW()

       WHERE id = $1

         AND user_type <> 'super_admin'

         AND deleted_at IS NULL

       RETURNING id`,

      [

        id,

        existingUser.email ? buildDeletedEmail(existingUser.id) : null,

        existingUser.phone ? buildDeletedUniqueValue('DELP', existingUser.id) : null,

        existingUser.nin ? buildDeletedUniqueValue('DELN', existingUser.id) : null,

      ]

    );



    if (!result.rows.length) {
      return res.status(404).json({ message: 'User not found or cannot be deleted' });
    }

    await createAdminAccountOperation({
      adminUserId: Number(id),
      actorId: req.user.id,
      actorName: getAdminOperationActorName(req.user),
      eventType: 'admin_deleted',
      note: reason,
      adminSnapshot: existingUser,
      metadata: {
        delete_mode: 'soft_delete',
      },
    });

    await logAction(req.user.id, 'DELETE_USER', 'user', id);


    res.json({ success: true, message: 'User deleted' });

  } catch (err) {

    req.logger.error(err);

    res.status(500).json({ message: 'Failed to delete user' });

  }

};



// PATCH /api/super/users/:id/promote

const promoteToAdmin = async (req, res) => {

  const { id } = req.params;



  try {
    const reason = String(req.body?.reason || req.body?.note || "").trim();
    if (!reason || reason.length > 2000) return res.status(400).json({message:"A promotion reason of up to 2,000 characters is required"});
    await ensureAdminAccountOperationSchema();

    const result = await db.query(

      `UPDATE users

       SET user_type = 'admin', updated_at = NOW()

       WHERE id = $1 AND user_type IN ('tenant','landlord','agent') AND deleted_at IS NULL AND is_active = TRUE

       RETURNING id`,

      [id]

    );



    if (!result.rows.length) {

      return res.status(404).json({ message: 'User not found or cannot be promoted' });

    }



    await createAdminAccountOperation({adminUserId:Number(id),actorId:req.user.id,actorName:getAdminOperationActorName(req.user),eventType:'user_promoted_to_admin',note:reason,metadata:{new_role:'admin'}});
    await logAction(req.user.id, 'PROMOTE_TO_ADMIN', 'user', id);



    res.json({ success: true, message: 'User promoted to admin' });

  } catch (err) {

    req.logger.error(err);

    res.status(500).json({ message: 'Failed to promote user' });

  }

};


module.exports = {
  getAllUsers,
  impersonateAdmin,
  banUser,
  unbanUser,
  deleteUser,
  promoteToAdmin,
};

