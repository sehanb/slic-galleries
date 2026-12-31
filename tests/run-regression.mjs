// SLIC General Galleries — API + browser regression runner.
//   node tests/run-regression.mjs            all suites (API end-to-end + browser workflows)
//   node tests/run-regression.mjs --sweep    also every page at 7 screen sizes
//   node tests/run-regression.mjs e2e judge  only the named suites
//   options: --keep (keep the scratch folder), --port 5091
// Data: the ORACLE development / test schema (OracleConnectionDev) is emptied and loaded with the anonymised test dataset
// (tests/fixtures/data) through the migration utility — so the run needs --oracle-test-schema to confirm that this schema may
// be overwritten (never the production database: the API refuses that identity). --restore <archive folder> re-imports that
// data afterwards. Photographs: a NEW scratch copy of images/ in the system temp folder; the project's own are never touched. The API is started from the built output (run `dotnet build` and `npm run build` first)
// in the Development environment (test sign-in), and restarted between groups because the sign-in rate limit is
// deliberately strict. Needs Node 20+, the .NET 8 SDK / runtime and Chrome (or set CHROME to Edge / Chromium).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), flag = f => args.includes(f);
const port = +(args[args.indexOf('--port') + 1] || 0) || 5091;
const GROUPS = [['api/e2e', 'browser/judge', 'browser/ws2'], ['browser/wiz', 'browser/appr'], ['browser/upl', 'browser/web'], ['browser/emp', 'browser/look'], ...(flag('--sweep') ? [['browser/sweep']] : [])];
const valued = new Set(['--port', '--restore']), only = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
const groups = GROUPS.map(g => g.filter(s => !only.length || only.includes(path.basename(s)))).filter(g => g.length);

if (!flag('--oracle-test-schema')) { console.error('This run empties and reloads the Oracle schema of OracleConnectionDev. Add --oracle-test-schema to confirm.'); process.exit(2); }
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'slic-regression-')), out = path.join(scratch, 'out');
fs.mkdirSync(out); fs.mkdirSync(path.join(scratch, 'data'));
fs.cpSync(path.join(ROOT, 'images'), path.join(scratch, 'images'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'tests', 'fixtures', 'data', 'GALLERY_AUTH_DEV.json'), path.join(scratch, 'data', 'GALLERY_AUTH_DEV.json'));
const UTIL = path.join(ROOT, 'database', 'migration', 'bin', 'Debug', 'net8.0', 'SLIC.Galleries.Migration.dll');
const util = (...a) => { const r = spawnSync('dotnet', [UTIL, ...a], { cwd: ROOT, encoding: 'utf8' }); if (r.status !== 0) throw new Error(a[0] + ' failed: ' + r.stdout + r.stderr); return r.stdout; };
util('reset', '--confirm-reset-dev-data'); util('migrate', '--apply', '--data', path.join(ROOT, 'tests', 'fixtures', 'data'));
console.log('Oracle test schema loaded with tests/fixtures/data');
const env = { ...process.env, SLIC_TEST_ROOT: scratch, SLIC_API: `http://localhost:${port}` };
console.log(`scratch copy: ${scratch}`);

let api = null;
const stop = () => { if (!api) return; try { process.platform === 'win32' ? execSync(`taskkill /PID ${api.pid} /T /F`, { stdio: 'ignore' }) : process.kill(-api.pid); } catch { /* already gone */ } api = null; };
async function start() {
  stop();
  api = spawn('dotnet', ['run', '--no-build', '--no-launch-profile', '--project', path.join(ROOT, 'backend', 'SLIC.Galleries.Api'), '--urls', env.SLIC_API], {
    env: { ...env, ASPNETCORE_ENVIRONMENT: 'Development', Auth__DevelopmentSignIn: 'true', Auth__DevFile: path.join(scratch, 'data', 'GALLERY_AUTH_DEV.json'), ImageStorage__RootDirectory: path.join(scratch, 'images') },
    stdio: ['ignore', fs.openSync(path.join(out, 'api.log'), 'a'), fs.openSync(path.join(out, 'api.log'), 'a')], detached: process.platform !== 'win32' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(env.SLIC_API + '/api/health')).ok) return; } catch { /* starting */ } await new Promise(r => setTimeout(r, 1000)); }
  throw new Error('The API did not start — see ' + path.join(out, 'api.log'));
}

let pass = 0, fail = 0; const failures = [];
try {
  for (const g of groups) {
    await start();
    for (const s of g) {
      const r = spawnSync(process.execPath, [path.join(ROOT, 'tests', s + '.mjs'), out], { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 });
      fs.writeFileSync(path.join(out, path.basename(s) + '.log'), (r.stdout || '') + (r.stderr || ''));   // full output per suite
      const lines = (r.stdout + r.stderr).split('\n'), p = lines.filter(l => l.startsWith('PASS')).length, f = lines.filter(l => l.startsWith('FAIL'));
      pass += p; fail += f.length; failures.push(...f.map(l => `${s}: ${l}`));
      if (r.status !== 0) { fail++; failures.push(`${s}: exited with code ${r.status} ${(r.stderr || '').split('\n').slice(-3).join(' ')}`); }
      const sweep = lines.find(l => /No horizontal scroll|PROBLEMS/.test(l));
      console.log(`${s.padEnd(16)} ${p} passed${f.length ? `, ${f.length} FAILED` : ''}${sweep ? ' — ' + sweep : ''}`);
      if (/PROBLEMS/.test(sweep || '')) { fail++; failures.push(...lines.filter(l => /^\s{2}\d+ \//.test(l))); }
    }
  }
} finally {
  stop();
  const restore = args.indexOf('--restore') >= 0 ? args[args.indexOf('--restore') + 1] : null;
  if (restore) { util('reset', '--confirm-reset-dev-data'); util('migrate', '--apply', '--data', restore); console.log('Oracle schema restored from ' + restore); }
}
console.log(`\nTOTAL ${pass} passed, ${fail} failed`); failures.forEach(f => console.log('  ' + f));
if (!flag('--keep')) { try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* Chrome may still hold a profile file */ } } else console.log('kept: ' + scratch);
process.exit(fail ? 1 : 0);
