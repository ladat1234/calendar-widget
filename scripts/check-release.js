// Runs before `npm run release`: the build must be able to reach GitHub and must not reuse a released version.
const { execFileSync } = require('child_process');
const pkg = require('../package.json');

const fail = (msg) => { console.error('\n✗ ' + msg + '\n'); process.exit(1); };
const pub = [].concat(pkg.build.publish || [])[0];
if (!pub || pub.provider !== 'github' || !pub.owner || pub.owner === 'OWNER') fail('build.publish in package.json has no GitHub owner/repo yet.');
if (!process.env.GH_TOKEN) fail('GH_TOKEN is not set. See docs/RELEASING.md, step "one-time setup".');

let tags = '';
try { tags = execFileSync('git', ['tag', '--list', 'v' + pkg.version], { encoding: 'utf8' }).trim(); } catch { /* no git */ }
if (tags) fail(`Version ${pkg.version} was already released (tag v${pkg.version}). Raise it first: npm version patch`);

console.log(`Releasing version ${pkg.version} to github.com/${pub.owner}/${pub.repo}`);
