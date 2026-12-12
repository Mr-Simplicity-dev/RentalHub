const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const adminService = fs.readFileSync(path.join(root, 'services', 'adminService.js'), 'utf8');
const detailScreen = fs.readFileSync(
  path.join(root, 'client', 'src', 'pages', 'admin', 'AdminApplicationDetail.jsx'),
  'utf8'
);
const listScreen = fs.readFileSync(
  path.join(root, 'client', 'src', 'pages', 'admin', 'AdminApplications.jsx'),
  'utf8'
);

const section = (source, startMarker, endMarker) => {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Missing ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `Missing ${endMarker}`);
  return source.slice(start, end);
};

test('admin application decisions load the owner and property area before saving', () => {
  const loader = section(
    adminService,
    'const loadApplicationForAdminDecision',
    'const buildApplicationDecisionMetadata'
  );
  assert.match(loader, /p\.landlord_id/);
  assert.match(loader, /l\.full_name AS landlord_name/);
  assert.match(loader, /l\.email AS landlord_email/);
  assert.match(loader, /s\.state_name AS property_state/);
  assert.match(loader, /p\.lga_name AS property_lga/);
  assert.match(loader, /applications\.status/);
  assert.match(loader, /stateCheck/);
});

test('an admin decision records ownership, the deciding admin and the property area', () => {
  const metadata = section(
    adminService,
    'const buildApplicationDecisionMetadata',
    'const ensureUserAccountOperationSchema'
  );
  assert.match(metadata, /on_behalf_of_landlord: true/);
  assert.match(metadata, /property_ownership:/);
  assert.match(metadata, /landlord_id/);
  assert.match(metadata, /landlord_name/);
  assert.match(metadata, /landlord_email/);
  assert.match(metadata, /decided_by_admin:/);
  assert.match(metadata, /admin_id/);
  assert.match(metadata, /admin_role/);
  assert.match(metadata, /jurisdiction:/);
  assert.match(metadata, /property_inside_assigned_area/);
  assert.match(metadata, /admin_assigned_state/);
  assert.match(metadata, /admin_assigned_city/);
});

test('approve and reject only change a pending application and save the governance record', () => {
  const approve = section(
    adminService,
    'exports.approveApplication',
    'exports.rejectApplication'
  );
  const reject = section(
    adminService,
    'exports.rejectApplication',
    'exports.verifyLedgerIntegrity'
  );

  for (const decision of [approve, reject]) {
    assert.match(decision, /loadApplicationForAdminDecision/);
    assert.match(decision, /application\.status !== 'pending'/);
    assert.match(decision, /AND status = 'pending'/);
    assert.match(decision, /buildApplicationDecisionMetadata/);
    assert.match(decision, /previousStatus: application\.status/);
    assert.match(decision, /recordApplicationOperation/);
    assert.match(decision, /on behalf of the property owner/);
  }

  assert.match(approve, /notifyApplicationApproved\(Number\(id\)\)/);
  assert.match(approve, /createDraftAgreementFromApplication/);
  assert.match(reject, /sendApplicationStatusUpdate/);
});

test('scoped admins can list applications because the state join is present', () => {
  const list = section(
    adminService,
    'exports.getAllApplications',
    '// DELETE (soft) /api/admin/users/:id'
  );
  assert.match(list, /LEFT JOIN states s ON s\.id = p\.state_id/);
  assert.match(list, /s\.state_name AS property_state/);
  assert.match(list, /p\.lga_name AS property_lga/);
  assert.match(list, /l\.full_name AS landlord_name/);
});

test('the application governance screen keeps its name, owner details and decision buttons', () => {
  assert.match(detailScreen, /Application governance/);
  assert.match(detailScreen, />\s*Approve\s*</);
  assert.match(detailScreen, />\s*Reject\s*</);
  assert.match(detailScreen, /Property Owner/);
  assert.match(detailScreen, /Owner Email/);
  assert.match(detailScreen, /app\.property_state/);
  assert.match(detailScreen, /app\.property_lga/);
  assert.match(detailScreen, /Property owner:/);
  assert.match(detailScreen, /Decision area:/);
  assert.match(listScreen, /property_state/);
  assert.match(listScreen, /property_lga/);
});
