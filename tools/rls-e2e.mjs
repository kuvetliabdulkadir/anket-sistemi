// Proje kökünden: node tools/rls-e2e.mjs
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const repo = resolve(import.meta.dirname, '..');
const backend = 'backend-nest';
const frontend = 'frontend';
const node = process.execPath;
const read = file => readFileSync(file, 'utf8');
const { Client } = createRequire(join(repo, backend, 'package.json'))('pg');
const secret = () => randomBytes(24).toString('hex');
const root = mkdtempSync(join(tmpdir(), 'anket-e2e-'));
const back = join(root, backend);
const front = join(root, frontend);
const name = 'anket-e2e-' + secret().slice(0, 12);
const database = 'anket_rls_test';
const restored = 'anket_restore_drill_' + Date.now() + '_test';
const password = secret();
const apiPassword = secret();
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/DATABASE_URL|^PG|^PHOTO_DRILL_|^VITE_|^SMTP_|^SMS_|^MAIL_|^WHATSAPP_|^NODE_ENV$|^PERF_TESTS$/i.test(key)) delete env[key];
}
let interrupted = false;
let active;
let started = false;

function stop() {
  interrupted = true;
  active?.kill('SIGTERM');
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

async function run(program, args, cwd = root, extra = {}, capture = false, cleanup = false) {
  if (interrupted && !cleanup) throw new Error('Test durduruldu.');
  return new Promise((ok, fail) => {
    const child = spawn(program, args, {
      cwd, env: { ...env, ...extra }, windowsHide: true,
      stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
    });
    active = child;
    let output = '';
    child.stdout?.on('data', chunk => { output += chunk; });
    child.once('error', fail);
    child.once('close', code => {
      active = undefined;
      if (code === 0) ok(output.trim());
      else fail(new Error(program + ' başarısız oldu (çıkış kodu ' + code + ').'));
    });
  });
}

const docker = (...args) => run('docker', args);
const pg = (...args) => docker('exec', name, ...args);
const js = (file, args, cwd, vars) => run(node, [file, ...args], cwd, vars);

function snapshot(project) {
  const src = join(repo, project);
  const dst = join(root, project);
  if (!existsSync(join(src, 'node_modules'))) throw new Error(project + ' içinde npm ci çalıştırın.');
  const skip = new Set(['node_modules', 'dist', '.git', '.vite', 'coverage', 'test-results', 'playwright-report']);
  cpSync(src, dst, {
    recursive: true,
    filter: file => !skip.has(basename(file)) && !basename(file).startsWith('.env') && !file.endsWith('.tsbuildinfo'),
  });
  symlinkSync(join(src, 'node_modules'), join(dst, 'node_modules'), 'junction');
  if (project === frontend) {
    for (const group of ['apps', 'packages']) {
      for (const pkg of readdirSync(join(dst, group))) {
        const dir = join(group, pkg, 'node_modules');
        if (existsSync(join(src, dir))) {
          cpSync(join(src, dir), join(dst, dir), {
            recursive: true, filter: file => !['.vite', '.vite-temp'].includes(basename(file)),
          });
        }
      }
    }
  }
}

// Test verisi hazırlığı ve doğrulama sorguları ayrıcalıklı bağlantı kullanır.
// Uygulamanın DATABASE_URL değeri her zaman anket_api rolüne aittir.
function prepareFixtures() {
  const dir = join(back, 'test');
  for (const file of readdirSync(dir, { recursive: true })) {
    if (!file.endsWith('.ts')) continue;
    const path = join(dir, file);
    const source = read(path);
    const updated = source.replaceAll('new Pool({ connectionString: process.env.DATABASE_URL })',
      'new Pool({ connectionString: process.env.FIXTURE_DATABASE_URL })');
    if (updated !== source) writeFileSync(path, updated);
  }
}

async function ports() {
  const servers = [];
  try {
    for (let i = 0; i < 3; i++) {
      const server = createServer();
      await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
      servers.push(server);
    }
    return servers.map(server => server.address().port);
  } finally {
    for (const server of servers) server.close();
  }
}

async function prepareBrowser() {
  const [api, panel, fill] = await ports();
  const helper = join(front, 'tests/helpers/live-ortam.ts');
  let source = read(helper);
  for (const [key, value] of Object.entries({ API_PORT: api, PANEL_PORT: panel, FILL_PORT: fill })) {
    source = source.replace(new RegExp('export const ' + key + ' = [0-9]+;'), 'export const ' + key + ' = ' + value + ';');
  }
  writeFileSync(helper, source);
  // Test sürücüsü yedeğin içeriğini doğrular. Web sunucusu yalnız API rolüyle başlar.
  writeFileSync(join(front, 'playwright.rls.config.ts'), [
    "import config from './playwright.live.config';",
    "const api = config.webServer[0];",
    "api.command = 'cd ../backend-nest && node dist/main.js';",
    "api.env.DATABASE_URL = process.env.RLS_API_URL;",
    "export default config;",
  ].join('\n'));
  return { E2E_PANEL_PORT: String(panel), E2E_FILL_PORT: String(fill) };
}

async function connect(url, action) {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  await client.connect();
  try { await action(client); } finally { await client.end(); }
}

async function startDatabase() {
  await run('docker', ['run', '--rm', '-d', '--name', name, '-p', '127.0.0.1::5432',
    '-e', 'POSTGRES_PASSWORD', '-e', 'POSTGRES_DB=' + database, '-e', 'TZ=Europe/Istanbul',
    'postgres:16-bookworm'], root, { POSTGRES_PASSWORD: password });
  started = true;
  const host = await run('docker', ['port', name, '5432/tcp'], root, {}, true);
  if (!/^127\.0\.0\.1:\d+$/.test(host)) throw new Error('Beklenmeyen PostgreSQL adresi.');
  const urls = db => ({
    admin: 'postgresql://postgres:' + password + '@' + host + '/' + db,
    api: 'postgresql://anket_api:' + apiPassword + '@' + host + '/' + db,
  });
  const { admin } = urls(database);
  for (let i = 0; i < 60; i++) {
    if (interrupted) throw new Error('Test durduruldu.');
    try {
      await connect(admin, client => client.query('SELECT 1'));
      return urls;
    } catch (error) {
      if (i === 59) throw error;
      await sleep(500);
    }
  }
}

async function checkRole(url) {
  await connect(url, async client => {
    const { rows: [row] } = await client.query(
      "SELECT current_user AS role, count(*)::int AS protected FROM pg_class WHERE relkind IN ('r','p') AND row_security_active(oid)");
    if (row.role !== 'anket_api' || !row.protected) throw new Error('API rolünde RLS etkin değil.');
    console.log('RLS etkin (' + row.role + ', ' + row.protected + ' tablo).');
  });
  await js('test-rls.mjs', [], back, { DATABASE_URL: url });
}

async function main() {
  console.log('Geçici test ortamı', name);
  snapshot(backend);
  snapshot(frontend);
  prepareFixtures();
  const mockEnv = await prepareBrowser();
  cpSync(join(repo, 'docker/test-rls.mjs'), join(back, 'test-rls.mjs'));
  await js('node_modules/@nestjs/cli/bin/nest.js', ['build'], back);
  const urls = await startDatabase();
  const { admin, api } = urls(database);
  const setup = { DATABASE_URL: admin };
  await js('dist/db/scripts/migrator.js', [], back, setup);
  await js('dist/db/seeds/seed-permissions.js', [], back, setup);
  await connect(admin, async client => {
    await client.query("CREATE ROLE anket_api LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT PASSWORD '" + apiPassword + "'");
    await client.query(read(join(repo, 'docker/db-grants.sql')));
  });
  await checkRole(api);

  console.log('Backend E2E ve performans testleri');
  await js('node_modules/vitest/vitest.mjs', [
    'run', '--config', 'vitest.config.e2e.ts', '--maxWorkers=4', '--hookTimeout=60000', '--testTimeout=30000',
  ], back, {
    // TEST_APP_DATABASE_URL: Nest havuzu test kancasıyla (test/helpers/rls-app-db.ts) bu role bağlanır.
    DATABASE_URL: api, TEST_APP_DATABASE_URL: api, FIXTURE_DATABASE_URL: admin, PERF_TESTS: '1',
    APP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  });

  const playwright = (config, vars) => js('node_modules/@playwright/test/cli.js',
    ['test', '-c', config, '--reporter=list'], front, vars);
  const live = (db, options = {}) => playwright('playwright.rls.config.ts', {
    DATABASE_URL: urls(db).admin, RLS_API_URL: urls(db).api, ...options,
  });
  console.log('Gerçek API ile tarayıcı testleri');
  await js('dist/db/seeds/seed-e2e-live.js', [], back, setup);
  await live(database);

  console.log('Fotoğraf yedeği ve geri yükleme');
  const photo = { PHOTO_DRILL_FILE: join(root, 'photo.json') };
  await js('dist/db/seeds/seed-e2e-live.js', [], back, setup);
  await live(database, photo);
  await pg('pg_dump', '-U', 'postgres', '-Fc', '-f', '/tmp/backup.dump', database);
  await pg('createdb', '-U', 'postgres', restored);
  await pg('pg_restore', '-U', 'postgres', '--exit-on-error', '-d', restored, '/tmp/backup.dump');
  await checkRole(urls(restored).api);
  await live(restored, { ...photo, PHOTO_DRILL_RESTORE: '1' });

  console.log('Sahte API ile tarayıcı testleri');
  await playwright('playwright.config.ts', mockEnv);
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  try {
    if (started) await run('docker', ['rm', '-f', '-v', name], root, {}, false, true);
  } finally {
    // mkdtemp her çağrıya özel bir dizin üretir. Bağlantılar hedefleriyle birlikte silinmez.
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
}
if (!process.exitCode) console.log('Tüm RLS ve E2E kontrolleri geçti.');
