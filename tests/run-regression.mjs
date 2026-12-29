// SLIC General Galleries — API + browser regression runner.
//   node tests/run-regression.mjs            all suites (API end-to-end + browser workflows)
//   node tests/run-regression.mjs --sweep    also every page at 7 screen sizes
//   node tests/run-regression.mjs e2e judge  only the named suites
//   options: --keep (keep the scratch folder), --port 5091
// Every run works on a NEW scratch copy of data/ and images/ in the system temp folder — the project's own data and
// photographs are never touched. The API is started from the built output (run `dotnet build` and `npm run build` first)
// in the Development environment (test sign-in), and restarted between groups because the sign-in rate limit is
// deliberately strict. Needs Node 20+, the .NET 8 SDK / runtime and Chrome (or set CHROME to Edge / Chromium).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), flag = f => args.includes(f);
const port = +(args[args.indexOf('--port') + 1] || 0) || 5091;
const GROUPS = [['api/e2e', 'browser/judge', 'browser/ws2'], ['browser/wiz', 'browser/appr'], ['browser/upl', 'browser/web'], ['browser/emp', 'browser/look'], ...(flag('--sweep') ? [['browser/sweep']] : [])];
const only = args.filter(a => !a.startsWith('--') && !/^\d+$/.test(a));
const groups = GROUPS.map(g => g.filter(s => !only.length || only.includes(path.basename(s)))).filter(g => g.length);

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'slic-regression-')), out = path.join(scratch, 'out');
fs.mkdirSync(out);
for (const d of ['data', 'images']) fs.cpSync(path.join(ROOT, d), path.join(scratch, d), { recursive: true });
// test-only sample administrators (SAMPLE-RS …) over the scratch copy; the real data keeps only the actual administrators
for (const f of fs.readdirSync(path.join(ROOT, 'tests', 'fixtures'))) fs.copyFileSync(path.join(ROOT, 'tests', 'fixtures', f), path.join(scratch, 'data', f));
const env = { ...process.env, SLIC_TEST_ROOT: scratch, SLIC_API: `http://localhost:${port}` };
console.log(`scratch copy: ${scratch}`);

let api = null;
const stop = () => { if (!api) return; try { process.platform === 'win32' ? execSync(`taskkill /PID ${api.pid} /T /F`, { stdio: 'ignore' }) : process.kill(-api.pid); } catch { /* already gone */ } api = null; };
async function start() {
  stop();
  api = spawn('dotnet', ['run', '--no-build', '--no-launch-profile', '--project', path.join(ROOT, 'backend', 'SLIC.Galleries.Api'), '--urls', env.SLIC_API], {
    env: { ...env, ASPNETCORE_ENVIRONMENT: 'Development', Auth__DevelopmentSignIn: 'true', DataStorage__JsonDirectory: path.join(scratch, 'data'), ImageStorage__RootDirectory: path.join(scratch, 'images') },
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
      const lines = (r.stdout + r.stderr).split('\n'), p = lines.filter(l => l.startsWith('PASS')).length, f = lines.filter(l => l.startsWith('FAIL'));
      pass += p; fail += f.length; failures.push(...f.map(l => `${s}: ${l}`));
      if (r.status !== 0) { fail++; failures.push(`${s}: exited with code ${r.status} ${(r.stderr || '').split('\n').slice(-3).join(' ')}`); }
      const sweep = lines.find(l => /No horizontal scroll|PROBLEMS/.test(l));
      console.log(`${s.padEnd(16)} ${p} passed${f.length ? `, ${f.length} FAILED` : ''}${sweep ? ' — ' + sweep : ''}`);
      if (/PROBLEMS/.test(sweep || '')) { fail++; failures.push(...lines.filter(l => /^\s{2}\d+ \//.test(l))); }
    }
  }
} finally { stop(); }
console.log(`\nTOTAL ${pass} passed, ${fail} failed`); failures.forEach(f => console.log('  ' + f));
if (!flag('--keep')) { try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* Chrome may still hold a profile file */ } } else console.log('kept: ' + scratch);
process.exit(fail ? 1 : 0);
