// Runs before `npm run dist`: the installer must contain the distributor's Google OAuth client,
// otherwise end users would be asked for a credentials file.
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'assets', 'google-client.json');
try {
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const c = json.installed || json.web;
  if (!c || !c.client_id || !c.client_secret) throw new Error('not an OAuth client file');
  if (!json.installed) console.warn('warning: client is not of type "Desktop app"');
  console.log('Google client OK:', c.client_id.split('-')[0] + '-…');
} catch (e) {
  console.error(`\nMissing or invalid ${path.relative(process.cwd(), file)} (${e.message}).`);
  console.error('Download the "Desktop app" OAuth client JSON from Google Cloud and save it there (see renderer/setup.html).\n');
  process.exit(1);
}
