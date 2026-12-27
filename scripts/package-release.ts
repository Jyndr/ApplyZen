// Node 24, Info-ZIP zip and unzip. Package only a fresh production build.
// Never copy source directories, exports, profiles, diagnostics or tests.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const dist = resolve('dist');
const release = resolve('release/artifacts');
const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
assert.equal(manifest.version, pkg.version);
assert(manifest.description.length <= 132);
assert.equal(manifest.manifest_version, 3);
assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'scripting', 'sidePanel', 'storage']);
assert.deepEqual(manifest.optional_host_permissions.sort(), ['http://*/*', 'https://*/*']);
assert(!manifest.host_permissions && !manifest.content_scripts);
assert(readFileSync('public/manifest.json').equals(readFileSync(join(dist, 'manifest.json'))));

const allowed = [
  /^(?:app\.js|background\.js|content\.js|manifest\.json|locations\.json|index\.html|LICENSE|THIRD_PARTY\.md|THIRD-PARTY-LICENSES\.md)$/,
  /^assets\/[\w.\-]+-[\w-]{8}\.(?:m?js|css)$/,
  /^icons\/applyzen-(?:16|24|32|48|64|128)\.png$/,
  /^location-notices\/(?:LICENSE|NOTICE-[\w.-]+\.txt)$/
];
const files: string[] = [];
function walk(folder = '') {
  for (const name of readdirSync(join(dist, folder))) {
    const path = folder ? folder + '/' + name : name;
    const file = join(dist, path);
    const stat = lstatSync(file);
    if (stat.isDirectory() && ['assets', 'icons', 'location-notices'].includes(path)) {
      walk(path);
      continue;
    }
    assert(stat.isFile() && allowed.some(re => re.test(path)), 'Unexpected package member ' + path);
    if (!path.endsWith('.png')) {
      const text = readFileSync(file, 'utf8');
      assert(!/\b(?:sk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{24,}|AIza[\w-]{24,}|ghp_\w{24,}|AKIA[A-Z0-9]{16})\b|BEGIN (?:RSA |EC )?PRIVATE KEY/.test(text), 'Possible secret in ' + path);
      assert(!/advanced-diagnostics-wrap|diagnostics-panel|extraction-debug|synthetic-only|@example\.test|\/Users\/|sourceMappingURL=/.test(text), 'Non-production content in ' + path);
    }
    files.push(path);
  }
}
walk();
files.sort();
for (const file of ['manifest.json', 'app.js', 'content.js', 'index.html', 'locations.json',
  'LICENSE', 'THIRD_PARTY.md', 'THIRD-PARTY-LICENSES.md', 'location-notices/LICENSE', 'location-notices/NOTICE-SOURCES.txt',
  manifest.background.service_worker, ...Object.values(manifest.icons) as string[]])
  assert(files.includes(file), 'Missing ' + file);
for (const file of ['LICENSE', 'THIRD_PARTY.md'])
  assert(readFileSync(join(dist, file)).equals(readFileSync(file)), 'Stale distribution notice ' + file);

mkdirSync(release, { recursive: true });
const temp = mkdtempSync(join(release, '.package-'));
const name = 'ApplyZen-' + manifest.version + '-chrome-web-store.zip';
const zip = join(temp, name);
try {
  execFileSync('zip', ['-q', '-X', '-9', zip, ...files], { cwd: dist });
  execFileSync('unzip', ['-tq', zip]);
  const entries = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).trim().split('\n');
  assert.deepEqual(entries, files);
  execFileSync('unzip', ['-q', zip, '-d', join(temp, 'check')]);
  for (const file of files) {
    assert(readFileSync(join(dist, file)).equals(readFileSync(join(temp, 'check', file))), 'Mismatch in ' + file);
  }
  const data = readFileSync(zip);
  renameSync(zip, join(release, name));
  console.log(name, files.length, 'verified files,', data.length, 'bytes');
  console.log('SHA-256', createHash('sha256').update(data).digest('hex'));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
