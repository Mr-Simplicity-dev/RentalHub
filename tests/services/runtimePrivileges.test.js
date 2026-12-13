const assert = require('node:assert/strict');
const test = require('node:test');
const { dropRuntimePrivileges } = require('../../config/utils/runtimePrivileges');

test('does not change the process identity without explicit configuration', () => {
  assert.doesNotThrow(() => dropRuntimePrivileges({ env: {}, platform: 'win32' }));
});

test('clears supplementary groups before dropping the Linux group and user', () => {
  let uid = 0;
  let gid = 0;
  let groups = [0, 27];
  const actions = [];
  const runtime = {
    env: { RENTALHUB_RUNTIME_UID: '612', RENTALHUB_RUNTIME_GID: '612' },
    platform: 'linux',
    getuid: () => uid, getgid: () => gid, getgroups: () => groups,
    setgroups(value) { actions.push('groups'); groups = value; },
    setgid(value) { actions.push('gid'); gid = value; },
    setuid(value) { actions.push('uid'); uid = value; },
  };
  dropRuntimePrivileges(runtime);
  assert.deepEqual(actions, ['groups', 'gid', 'uid']);
  dropRuntimePrivileges(runtime);
  assert.deepEqual(actions, ['groups', 'gid', 'uid']);
});

test('refuses root, incomplete settings and unexpected non-root identities', () => {
  assert.throws(() => dropRuntimePrivileges({
    env: { RENTALHUB_RUNTIME_UID: '0', RENTALHUB_RUNTIME_GID: '612' }, platform: 'linux',
  }), /non-root/);
  assert.throws(() => dropRuntimePrivileges({
    env: { RENTALHUB_RUNTIME_UID: '612' }, platform: 'linux',
  }), /non-root/);
  assert.throws(() => dropRuntimePrivileges({
    env: { RENTALHUB_RUNTIME_UID: '612', RENTALHUB_RUNTIME_GID: '612' },
    platform: 'linux', getuid: () => 663, getgid: () => 663, getgroups: () => [],
  }), /restricted service identity/);
});
