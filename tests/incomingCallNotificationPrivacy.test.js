const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('incoming call lock-screen preview hides caller identity', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '../RentalHubMobile/android/app/src/main/java/com/rentalhubng/RentalHubIncomingCalls.kt'),
    'utf8'
  );
  const publicVersion = source.match(/val publicVersion = NotificationCompat\.Builder[\s\S]*?\.build\(\)/)?.[0];

  assert.ok(publicVersion);
  assert.match(source, /setVisibility\(NotificationCompat\.VISIBILITY_PRIVATE\)/);
  assert.match(source, /setPublicVersion\(publicVersion\)/);
  assert.match(publicVersion, /setContentTitle\("Incoming call"\)/);
  assert.match(publicVersion, /setContentText\("Open Amana RentalHub to answer\."\)/);
  assert.doesNotMatch(publicVersion, /callerName|callerDetail/);
});
