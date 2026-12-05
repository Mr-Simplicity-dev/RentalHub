'use strict';

const { ALL_ADMIN_ROLES, CREATABLE_ADMIN_ROLES, normalizeRole } = require('../config/utils/roleHierarchy');
const { getRoleLabel } = require('./callDirectoryService');

const aliases = {
  admin: 'lga_admin',
  fumigation_admin: 'lga_fumigation_admin',
  transportation_admin: 'lga_transportation_admin',
};
const canonicalRole = role => aliases[String(role || '').trim().toLowerCase()] || normalizeRole(role);
const staffRoles = [...new Set([...ALL_ADMIN_ROLES, ...CREATABLE_ADMIN_ROLES, 'zonal_support_admin'].map(canonicalRole))];
const isStaff = role => staffRoles.includes(canonicalRole(role));
const eligibleRoles = senderRole => {
  const role = canonicalRole(senderRole);
  if (role === 'super_admin') return [...new Set([...staffRoles, 'tenant', 'landlord'])];
  if (role === 'lga_admin') return ['tenant', 'landlord', 'super_admin'];
  if (['tenant', 'landlord'].includes(role)) return ['lga_admin', 'super_admin'];
  // Other staff can communicate with Super Admin without granting unrestricted
  // access to customers or other departments.
  if (isStaff(role)) return ['super_admin'];
  return [];
};
const databaseRoles = roles => [...new Set(roles.flatMap(role => [role, ...Object.keys(aliases).filter(alias => aliases[alias] === role)]))];
const roleLabel = role => getRoleLabel(canonicalRole(role));
const roleOptions = senderRole => eligibleRoles(senderRole).map(value => ({ value, label: roleLabel(value) }));
const canSendMessage = (senderRole, receiverRole, messageType = 'general') => {
  const sender = canonicalRole(senderRole), receiver = canonicalRole(receiverRole);
  if (!eligibleRoles(sender).includes(receiver)) return false;
  if (messageType === 'escalation') return sender === 'lga_admin' && receiver === 'super_admin';
  if (messageType !== 'general') return false;
  return !(sender === 'lga_admin' && receiver === 'super_admin');
};

module.exports = { canonicalRole, eligibleRoles, databaseRoles, roleOptions, roleLabel, canSendMessage };
