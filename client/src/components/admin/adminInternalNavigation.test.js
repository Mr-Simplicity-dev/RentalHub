import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const files = [
  'pages/SuperAdminDashboard.jsx',
  'pages/admin/AdminDashboard.jsx',
  'pages/admin/StateAdminDashboard.jsx',
  'pages/admin/RecruitmentAdminDashboard.jsx',
  'components/admin/PropertiesTab.jsx',
  'components/admin/SupportTicketWorkspace.jsx',
  'components/admin/SupportTicketServicePanel.jsx',
  'components/admin/DepartmentSupportEscalations.jsx',
  'components/admin/PendingAdminApprovalsTab.jsx',
];

test('admin screens navigate internally without full-page reloads', () => {
  for (const file of files) {
    const source = fs.readFileSync(path.join(sourceRoot, file), 'utf8');
    expect(source, file).not.toMatch(/<a\b[^>]*\bhref=\{?["'`]\/(?:admin|super-admin|messages|dashboard)/);
    expect(source, file).not.toMatch(/window\.location\.href\s*=\s*`?\/(?:admin|super-admin|messages|dashboard)/);
  }
});
