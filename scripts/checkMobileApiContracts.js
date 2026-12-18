const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const mobile = path.resolve(__dirname, '../RentalHubMobile');
if (!fs.existsSync(path.join(mobile, 'src')) || !fs.existsSync(path.join(mobile, 'index.js'))) {
  console.log('Mobile submodule is not checked out. Run this check with RentalHubMobile present.');
  process.exit(0);
}
const checker = path.join(mobile, 'scripts/audit-platform-contracts.cjs');
if (!fs.existsSync(checker)) { console.error('Update the mobile submodule before running the route audit.'); process.exit(1); }
const callSounds = ['call_normal.wav', 'call_greeting.wav', 'call_ringback.wav']
  .map((name) => path.join(mobile, 'assets/call-sounds', name));
if (callSounds.some((file) => !fs.existsSync(file))) {
  const prepare = path.join(mobile, 'scripts/prepare-call-sounds.cjs');
  const prepareAlt = path.join(mobile, 'scripts/prepare-call-sounds.js');
  const prepareScript = fs.existsSync(prepare) ? prepare : (fs.existsSync(prepareAlt) ? prepareAlt : null);
  if (prepareScript) {
    const prepared = spawnSync(process.execPath, [prepareScript], { cwd: mobile, stdio: 'inherit' });
    if (prepared.status !== 0) process.exit(prepared.status === null ? 1 : prepared.status);
  }
}
const result = spawnSync(process.execPath, [checker, ...process.argv.slice(2)], { cwd: mobile, stdio: 'inherit' });
process.exit(result.status === null ? 1 : result.status);
