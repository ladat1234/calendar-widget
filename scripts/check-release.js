// Runs before `npm run release`: the build must be able to reach GitHub and must not reuse a released version.
const pkg = require('../package.json');

const fail = (msg) => { console.error('\n✗ ' + msg + '\n'); process.exit(1); };
const pub = [].concat(pkg.build.publish || [])[0];
if (!pub || pub.provider !== 'github' || !pub.owner || pub.owner === 'OWNER') fail('build.publish in package.json has no GitHub owner/repo yet.');
if (!process.env.GH_TOKEN) fail('GH_TOKEN is not set. See docs/RELEASING.md, step "one-time setup".');

// `npm version` has already created the local tag, so ask GitHub whether this version was released.
async function alreadyReleased() {
  const url = `https://api.github.com/repos/${pub.owner}/${pub.repo}/releases/tags/v${pkg.version}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, 'User-Agent': 'calendar-widget-release' } });
  if (res.status === 404) return false;
  if (!res.ok) fail(`Could not check GitHub releases (HTTP ${res.status}).`);
  return !(await res.json()).draft;
}

(async () => {
  if (await alreadyReleased()) fail(`Version ${pkg.version} is already published on GitHub. Raise it first: npm version patch`);
  console.log(`Releasing version ${pkg.version} to github.com/${pub.owner}/${pub.repo}`);
})();
