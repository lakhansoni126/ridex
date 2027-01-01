// Checks the lines of setup.sh that need a server to run, and runs scripts/backup.sh.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replaceAll('\r', '');

test('setup.sh redirects old addresses to clean ones, once and only within the site', () => {
  const rules = [...read('deploy/setup.sh').matchAll(/^if \(\\\$request_uri ~ (.*)\) \{\n {4}return 301 (.*);\n\}$/gm)]
    .map(([, re, to]) => [new RegExp(re.replace(/\\\$$/, '$')), to.replaceAll('\\$', '$')]);
  const redirect = (uri) => {
    const [re, to] = rules.find(([r]) => r.test(uri)) ?? [];
    return re ? to.replace(/\$(\d)/g, (_, n) => uri.match(re)[n] ?? '') : null;
  };
  for (const [from, to] of Object.entries({
    '/features.html': '/features', '/features/live-map.html?a=1': '/features/live-map?a=1', '/index.html': '/',
    '/index.html?a=1': '/?a=1', '/features/index.html': '/features', '/features/': '/features', '/blog/a/': '/blog/a',
    '//evil.example/x.html': '/evil.example/x', '/signin.html': '/', '/account.html?next=x': '/',
  })) {
    assert.strictEqual(redirect(from), to, from);
    assert.strictEqual(redirect(to), null, `${from} loops`);
  }
  // The first switch checks the old sitemap's addresses as these redirects leave them.
  const old = ['/', '/features.html', '/features/live-map.html', '/index.html', '/features/index.html', '/features/', '/blog/a/',
    '/signin.html', '/blog'];
  const clean = read('deploy/setup.sh').match(/^clean\(\) \{.*\}$/m)[0];
  const out = spawnSync('bash', ['-c', `${clean}\nclean`], { input: `${old.join('\n')}\n`, encoding: 'utf8' });
  assert.deepStrictEqual(out.stdout.trim().split('\n'), old.map((uri) => redirect(uri) ?? uri), out.stderr);
  for (const uri of ['/', '/features', '/?q=a.html', '/blog?x=/', '/sitemap.xml', '/api/v1/leads']) assert.strictEqual(redirect(uri), null, uri);
});

test('setup.sh sends the CMS pages to port 8001 and leaves dotfiles and the certbot site files alone', () => {
  const setup = read('deploy/setup.sh');
  assert.ok(setup.includes('location ~ /\\.(?!well-known) {'));
  const cms = new RegExp(setup.match(/^location ~ (\^\/\(.*\)\\\$) \{$/m)[1].replace('\\$', '$'));
  for (const uri of ['/', '/features', '/features/live-map', '/blog', '/blog/a', '/contact', '/privacy', '/terms',
    '/robots.txt', '/sitemap.xml', '/uploads/a.png']) assert.match(uri, cms);
  for (const uri of ['/lead.js', '/_astro/a.css', '/og-image.png', '/blogs', '/contact.js', '/api/v1/leads']) assert.doesNotMatch(uri, cms);
  // Every location that proxies to the CMS passes the real host and visitor address, over any sent ones.
  const proxied = setup.split(/^location /m).slice(1).map((l) => l.split('\n}')[0]).filter((l) => l.includes('proxy_pass $CMS;'));
  assert.strictEqual(proxied.length, 3);
  for (const block of proxied) {
    assert.match(block, /proxy_set_header Host \\\$(goridex_)?host;/);
    assert.ok(block.includes('proxy_set_header X-Forwarded-For \\$remote_addr;'));
  }
  assert.doesNotMatch(setup, />\s*"\$(ADMIN_)?CONF"|sites-enabled|^\s*certbot /m);
});

// Runs scripts/backup.sh with a stand-in for docker.
test('backup.sh keeps 14 of each backup and a failed dump removes none', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'app/storage/cms'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'out'));
  for (let i = 10; i < 30; i++) {
    for (const name of [`db-200001${i}.dump`, `cms-200001${i}.tar.gz`]) fs.writeFileSync(path.join(dir, 'out', name), 'x');
  }
  const script = read('../scripts/backup.sh');
  const run = (docker) => spawnSync('bash', ['-c', `docker() { ${docker}; }\n${script}`],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, RIDEX_APP: 'app', RIDEX_BACKUPS: 'out' } });
  const list = (prefix) => fs.readdirSync(path.join(dir, 'out')).filter((f) => f.startsWith(prefix) && !f.endsWith('.part')).sort();

  assert.notStrictEqual(run('return 1').status, 0);
  assert.strictEqual(list('db-').length, 20);
  const good = run('echo dump');
  assert.strictEqual(good.status, 0, good.stderr);
  for (const prefix of ['db-', 'cms-']) {
    assert.strictEqual(list(prefix).length, 14, prefix);
    assert.ok(list(prefix)[0].startsWith(`${prefix}20000117`), prefix);
  }
});
