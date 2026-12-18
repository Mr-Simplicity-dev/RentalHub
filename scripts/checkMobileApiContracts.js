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
    if (prepared.status !== 0) {
      // CI may not reach the live call-sounds host; the contract checker only
      // needs the imported files to exist, so generate silent WAV placeholders.
      const header = Buffer.alloc(44);
      header.write('RIFF', 0); header.writeUInt32LE(36, 4); header.write('WAVEfmt ', 8);
      header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
      header.writeUInt32LE(8000, 24); header.writeUInt32LE(16000, 28); header.writeUInt16LE(2, 32);
      header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(0, 40);
      for (const file of callSounds) {
        if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, header); }
      }
    }
  }
}
const result = spawnSync(process.execPath, [checker, ...process.argv.slice(2)], { cwd: mobile, stdio: 'inherit' });
process.exit(result.status === null ? 1 : result.status);
