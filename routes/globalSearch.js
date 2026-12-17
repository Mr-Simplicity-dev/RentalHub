const express = require('express');
const router = express.Router();
const db = require('../config/middleware/database');
const { authenticate } = require('../config/middleware/auth');

// One header search for the entire dashboard.
// Role-scoped: national/super admins see all; state/zonal/LGA admins see
// their assigned area; landlords/agents see their own properties and related
// records; tenants see public properties plus their own records.
const NATIONAL = /^(super_|national_)/;
const ADMINISH = /(admin|lawyer|support|financial|transportation|fumigation|marketing|recruitment|seo)/;

function scopeFor(user) {
  const role = String(user?.user_type || '').toLowerCase();
  if (role === 'super_admin' || NATIONAL.test(role)) return { kind: 'all', role };
  if (ADMINISH.test(role)) {
    return {
      kind: 'area', role,
      state: user.assigned_state || null,
      zone: user.assigned_zone || null,
      lga: user.assigned_lga || null,
    };
  }
  if (role === 'landlord' || role === 'agent') return { kind: 'owner', role };
  return { kind: 'self', role };
}

router.get('/', authenticate, async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q.length < 2) return res.json({ success: true, data: { results: [] } });
  const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
  const scope = scopeFor(req.user);
  const uid = req.user.id;
  const results = [];
  const push = (type, rows, map) => rows.forEach((r) => results.push({ type, ...map(r) }));

  const section = async (name, fn) => { try { await fn(); } catch (e) { console.error(`[globalSearch] ${name} failed:`, e.message); } };
  try {
    // Properties
    await section('properties', async () => {
      const params = [like];
      let where = `(p.title ILIKE $1 OR p.city ILIKE $1 OR p.area ILIKE $1 OR p.full_address ILIKE $1 OR CAST(p.id AS TEXT) = $2)`;
      params.push(q);
      if (scope.kind === 'owner') { params.push(uid); where += ` AND p.landlord_id = $${params.length}`; }
      if (scope.kind === 'area' && scope.state) { params.push(scope.state); where += ` AND (s.state_name ILIKE $${params.length} OR p.city ILIKE $${params.length})`; }
      const { rows } = await db.query(
        `SELECT p.id, p.title, p.city, p.area, s.state_name FROM properties p
         LEFT JOIN states s ON p.state_id = s.id WHERE ${where} ORDER BY p.id DESC LIMIT 6`, params);
      push('property', rows, (r) => ({
        id: r.id, title: r.title || `Property #${r.id}`,
        subtitle: [r.area, r.city, r.state_name].filter(Boolean).join(', '),
        path: scope.kind === 'all' || scope.kind === 'area' ? `/admin/properties/${r.id}` : `/properties/${r.id}`,
      }));
    });

    // Users / tenants (admin scopes only; never expose sensitive fields)
    if (scope.kind === 'all' || scope.kind === 'area') await section('users', async () => {
      const params = [like, q];
      let where = `(full_name ILIKE $1 OR email ILIKE $1 OR phone ILIKE $1 OR CAST(id AS TEXT) = $2) AND deleted_at IS NULL`;
      if (scope.kind === 'area' && scope.state) { params.push(scope.state); where += ` AND (assigned_state ILIKE $${params.length} OR assigned_city ILIKE $${params.length})`; }
      const { rows } = await db.query(
        `SELECT id, full_name, email, user_type FROM users WHERE ${where} ORDER BY id DESC LIMIT 6`, params);
      push('user', rows, (r) => ({
        id: r.id, title: r.full_name || r.email || `User #${r.id}`,
        subtitle: `${String(r.user_type || '').replace(/_/g, ' ')} · ${r.email || ''}`,
        path: `/admin/users/${r.id}`,
      }));
    });

    // Payments (own for non-admins, all/area for admins)
    await section('payments', async () => {
      const params = [like, q];
      let where = `(pay.transaction_reference ILIKE $1 OR CAST(pay.id AS TEXT) = $2 OR CAST(pay.amount AS TEXT) = $2)`;
      if (scope.kind === 'self' || scope.kind === 'owner') { params.push(uid); where += ` AND pay.user_id = $${params.length}`; }
      const { rows } = await db.query(
        `SELECT pay.id, pay.amount, pay.payment_type, pay.payment_status, pay.transaction_reference
         FROM payments pay WHERE ${where} ORDER BY pay.id DESC LIMIT 5`, params);
      push('payment', rows, (r) => ({
        id: r.id, title: `₦${Number(r.amount || 0).toLocaleString()} · ${String(r.payment_type || 'payment').replace(/_/g, ' ')}`,
        subtitle: `${r.payment_status || ''} ${r.transaction_reference || ''}`.trim(),
        path: scope.kind === 'all' || scope.kind === 'area' ? '/admin/ledger' : '/payment-history',
      }));
    });

    // Applications
    await section('applications', async () => {
      const params = [like, q];
      let where = `(p.title ILIKE $1 OR CAST(a.id AS TEXT) = $2 OR a.status ILIKE $1)`;
      if (scope.kind === 'self') { params.push(uid); where += ` AND a.tenant_id = $${params.length}`; }
      if (scope.kind === 'owner') { params.push(uid); where += ` AND p.landlord_id = $${params.length}`; }
      const { rows } = await db.query(
        `SELECT a.id, a.status, p.title FROM applications a JOIN properties p ON a.property_id = p.id
         WHERE ${where} ORDER BY a.id DESC LIMIT 5`, params).catch(() => ({ rows: [] }));
      push('application', rows, (r) => ({
        id: r.id, title: `Application #${r.id} · ${r.title || ''}`,
        subtitle: r.status || '',
        path: scope.kind === 'all' || scope.kind === 'area' ? `/admin/applications/${r.id}` : '/applications',
      }));
    });

    // Extra dashboard items (admin scopes): guarded generic table search so
    // typing any dashboard item/record type finds it; missing tables -> skip.
    if (scope.kind === 'all' || scope.kind === 'area') {
      const tables = [
        ['broadcasts','broadcast','/admin/broadcasts'],['disputes','dispute','/admin/disputes'],
        ['support_tickets','ticket','/admin/support'],['reports','report','/admin/reports'],
        ['survey_responses','survey','/admin/survey'],['ad_spaces','ad','/admin/ads'],
        ['virtual_accounts','account','/admin/virtual-accounts'],
        ['property_damage_reports','maintenance','/admin/maintenance'],
        ['recruitment_applications','recruitment','/admin/recruitment'],
        ['transportation_bookings','transport','/admin/transportation'],
        ['fumigation_requests','fumigation','/admin/fumigation'],
        ['identity_verification_requests','verification','/admin/verifications'],
        ['lawyer_cases','legal','/admin/legal'],['bank_transfer_requests','transfer','/admin/bank-transfers'],
      ];
      for (const [table,type,path] of tables) {
        await section(table, async () => {
          const { rows: cols } = await db.query(
            `SELECT column_name FROM information_schema.columns WHERE table_name=$1 AND data_type IN ('character varying','text','character')`, [table]);
          if (!cols.length) return;
          const names = cols.map(c=>c.column_name).filter(n=>!/password|token|nin|passport|secret/i.test(n)).slice(0,12);
          if (!names.length) return;
          const where = names.map((n,i)=>`CAST("${n}" AS TEXT) ILIKE $1`).join(' OR ');
          const titleCol = names.find(n=>/title|name|subject|reference|code/i.test(n)) || names[0];
          const { rows } = await db.query(
            `SELECT id, CAST("${titleCol}" AS TEXT) AS title FROM "${table}" WHERE (${where}) ORDER BY id DESC LIMIT 4`, [like]);
          push(type, rows, (r)=>({ id:r.id, title:r.title||`${type} #${r.id}`, subtitle:type, path }));
        });
      }
    }

    return res.json({ success: true, data: { results: results.slice(0, 20) } });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Search failed' });
  }
});

module.exports = router;
