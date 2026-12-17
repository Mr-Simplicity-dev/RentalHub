const express = require('express');
const router = express.Router();
const db = require('../config/middleware/database');
const { authenticate } = require('../config/middleware/auth');

// Header search scoped to the CURRENT dashboard only (Simple, 2026-12-17):
// in Transportation it searches transportation only, in Marketing only
// marketing, etc. No universal/outside results. The frontend passes
// ?scope=<dashboard>&base=<dashboard path>; the scope is validated against
// the user's role, so a dashboard cannot search another dashboard's records.
// Super Admin's own dashboard legitimately contains everything.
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


// Record types each dashboard may search — only its own.
const DASHBOARD_RECORDS = {
  super_admin: null, // null = everything (its dashboard contains all)
  admin: ['property','user','application','payment','dispute','report','verification'],
  state_admin: ['property','user','application','payment','dispute','report','verification'],
  financial: ['payment','transfer','account'],
  support: ['ticket','dispute','report'],
  fumigation: ['fumigation'],
  transportation: ['transport'],
  recruitment: ['recruitment'],
  seo: ['property','ad'],
  tenant: ['property','payment','application'],
  landlord: ['property','application','payment'],
  agent: ['property','application'],
  marketing: ['survey'],
  lawyer: ['legal','dispute'],
};
// Dashboard families each role is allowed to search (its own dashboard).
function allowedDashboards(role) {
  if (role === 'super_admin') return Object.keys(DASHBOARD_RECORDS);
  if (/transportation/.test(role)) return ['transportation'];
  if (/fumigation/.test(role)) return ['fumigation'];
  if (/support/.test(role)) return ['support'];
  if (/financial/.test(role)) return ['financial'];
  if (/recruitment/.test(role)) return ['recruitment'];
  if (/seo/.test(role)) return ['seo'];
  if (/lawyer/.test(role)) return ['lawyer'];
  if (role === 'marketing_agent' || /marketing/.test(role)) return ['marketing'];
  if (role === 'state_admin' || role === 'zonal_admin') return ['state_admin','admin'];
  if (role === 'admin' || role === 'lga_admin') return ['admin'];
  if (['tenant','landlord','agent'].includes(role)) return [role];
  return [];
}
function resolveDashboard(req) {
  const role = String(req.user?.user_type || '').toLowerCase();
  const allowed = allowedDashboards(role);
  const requested = String(req.query.scope || '').trim().toLowerCase();
  if (requested) return allowed.includes(requested) ? requested : null; // other dashboard -> nothing
  return allowed[0] || null;
}

router.get('/', authenticate, async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q.length < 2) return res.json({ success: true, data: { results: [] } });
  const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
  const scope = scopeFor(req.user);
  const dashboard = resolveDashboard(req);
  if (!dashboard) return res.json({ success: true, data: { results: [] } });
  const allowedTypes = DASHBOARD_RECORDS[dashboard];
  const can = (type) => !allowedTypes || allowedTypes.includes(type);
  const base = /^\/(admin|super-admin)(\/[a-z0-9\/-]*)?$/i.test(String(req.query.base || ''))
    ? String(req.query.base) : null;
  const uid = req.user.id;
  const results = [];
  const push = (type, rows, map) => rows.forEach((r) => results.push({ type, ...map(r) }));

  const section = async (name, fn) => { try { await fn(); } catch (e) { console.error(`[globalSearch] ${name} failed:`, e.message); } };
  try {
    // Properties
    if (can('property')) await section('properties', async () => {
      const params = [like];
      let where = `(p.title ILIKE $1 OR p.city ILIKE $1 OR p.area ILIKE $1 OR p.full_address ILIKE $1 OR CAST(p.id AS TEXT) = $2)`;
      params.push(q);
      if (scope.kind === 'owner') { params.push(uid); where += ` AND p.landlord_id = $${params.length}`; }
      if (scope.kind === 'area') { if (!scope.state) return; params.push(scope.state); where += ` AND (s.state_name ILIKE $${params.length} OR p.city ILIKE $${params.length})`; }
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
    if (can('user') && (scope.kind === 'all' || scope.kind === 'area')) await section('users', async () => {
      const params = [like, q];
      let where = `(full_name ILIKE $1 OR email ILIKE $1 OR phone ILIKE $1 OR CAST(id AS TEXT) = $2) AND deleted_at IS NULL`;
      if (scope.kind === 'area') { if (!scope.state) return; params.push(scope.state); where += ` AND (assigned_state ILIKE $${params.length} OR assigned_city ILIKE $${params.length})`; }
      const { rows } = await db.query(
        `SELECT id, full_name, email, user_type FROM users WHERE ${where} ORDER BY id DESC LIMIT 6`, params);
      push('user', rows, (r) => ({
        id: r.id, title: r.full_name || r.email || `User #${r.id}`,
        subtitle: `${String(r.user_type || '').replace(/_/g, ' ')} · ${r.email || ''}`,
        path: `/admin/users/${r.id}`,
      }));
    });

    // Payments (own for non-admins, all/area for admins)
    if (can('payment')) await section('payments', async () => {
      const params = [like, q];
      let where = `(pay.transaction_reference ILIKE $1 OR CAST(pay.id AS TEXT) = $2 OR CAST(pay.amount AS TEXT) = $2)`;
      if (scope.kind === 'self' || scope.kind === 'owner') { params.push(uid); where += ` AND pay.user_id = $${params.length}`; }
      if (scope.kind === 'area') {
        if (!scope.state) return; // area role without assigned state: fail closed
        params.push(scope.state); where += ` AND payer.assigned_state ILIKE $${params.length}`;
      }
      const { rows } = await db.query(
        `SELECT pay.id, pay.amount, pay.payment_type, pay.payment_status, pay.transaction_reference
         FROM payments pay LEFT JOIN users payer ON payer.id = pay.user_id
         WHERE ${where} ORDER BY pay.id DESC LIMIT 5`, params);
      push('payment', rows, (r) => ({
        id: r.id, title: `₦${Number(r.amount || 0).toLocaleString()} · ${String(r.payment_type || 'payment').replace(/_/g, ' ')}`,
        subtitle: `${r.payment_status || ''} ${r.transaction_reference || ''}`.trim(),
        path: scope.kind === 'all' || scope.kind === 'area' ? '/admin/ledger' : '/payment-history',
      }));
    });

    // Applications
    if (can('application')) await section('applications', async () => {
      const params = [like, q];
      let where = `(p.title ILIKE $1 OR CAST(a.id AS TEXT) = $2 OR a.status ILIKE $1)`;
      if (scope.kind === 'self') { params.push(uid); where += ` AND a.tenant_id = $${params.length}`; }
      if (scope.kind === 'owner') { params.push(uid); where += ` AND p.landlord_id = $${params.length}`; }
      if (scope.kind === 'area') {
        if (!scope.state) return;
        params.push(scope.state);
        where += ` AND EXISTS (SELECT 1 FROM states st WHERE st.id = p.state_id AND st.state_name ILIKE $${params.length})`;
      }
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
    if (dashboard === 'marketing' || dashboard === 'lawyer' || scope.kind === 'all' || scope.kind === 'area') {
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
      for (const [table,type,defaultPath] of tables) {
        if (!can(type)) continue;
        const path = base || defaultPath;
        await section(table, async () => {
          const { rows: cols } = await db.query(
            `SELECT column_name, data_type FROM information_schema.columns WHERE table_name=$1`, [table]);
          if (!cols.length) return;
          const allCols = cols.map(c=>c.column_name);
          const names = cols.filter(c=>['character varying','text','character'].includes(c.data_type))
            .map(c=>c.column_name).filter(n=>!/password|token|nin|passport|secret/i.test(n)).slice(0,12);
          if (!names.length) return;
          const where = names.map((n)=>`CAST("${n}" AS TEXT) ILIKE $1`).join(' OR ');
          const titleCol = names.find(n=>/title|name|subject|reference|code/i.test(n)) || names[0];
          // Scope filter on EVERY generic branch (security fix): marketing /
          // lawyer see only their own records; area roles only their state
          // (fail closed when the table carries no area column or the user
          // has no assigned state). National/super scope is dashboard-bound
          // by allowedDashboards above.
          const params = [like];
          let scopeWhere = '';
          const ownerCol = ['marketing_agent_id','agent_id','lawyer_id','lawyer_user_id','created_by','created_by_user_id','user_id']
            .find(c=>allCols.includes(c));
          const stateCol = ['state','state_name','assigned_state','property_state'].find(c=>allCols.includes(c));
          if (dashboard === 'marketing' || dashboard === 'lawyer') {
            if (!ownerCol) return;
            params.push(uid); scopeWhere = ` AND "${ownerCol}" = $${params.length}`;
          } else if (scope.kind === 'area') {
            if (!scope.state || !stateCol) return;
            params.push(scope.state); scopeWhere = ` AND CAST("${stateCol}" AS TEXT) ILIKE $${params.length}`;
          }
          const { rows } = await db.query(
            `SELECT id, CAST("${titleCol}" AS TEXT) AS title FROM "${table}" WHERE (${where})${scopeWhere} ORDER BY id DESC LIMIT 4`, params);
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
