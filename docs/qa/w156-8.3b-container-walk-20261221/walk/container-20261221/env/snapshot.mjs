// W156 环境快照（只读）：node env/snapshot.mjs before|after|before-devtools|after-devtools
// 查询：宿主 9 服务 PID/启动时间/监听、H5 5173 PID 1436、容器栈状态、15173/18081 监听与响应、
// git HEAD/status、tasks.md 4.2 行、DevTools 进程；只读，不启停/修改任何服务或容器。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(OUT, '../../../../../..');
const phase = ['before', 'after', 'before-devtools', 'after-devtools'].includes(process.argv[2]) ? process.argv[2] : 'before';
const at = new Date().toISOString();
const ps = (script) => execFileSync('powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`], { encoding: 'utf8' }).trim();
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

const services = [
  { svc: 'host-acc', pid: 13332, port: 8080 },
  { svc: 'host-gateway', pid: 11220, port: 8081 },
  { svc: 'host-cred', pid: 6700, port: 8085 },
  { svc: 'host-prod', pid: 14120, port: 8086 },
  { svc: 'host-profile', pid: 8520, port: 8088 },
  { svc: 'host-aicore', pid: 2604, port: 8083, expectedListener: 21164 },
  { svc: 'host-assist', pid: 3736, port: 8082, expectedListener: 24204 },
  { svc: 'host-trade', pid: 11608, port: 8087 },
  { svc: 'host-delivery', pid: 11852, port: 8084 },
];
const pids = [...services.map((s) => s.pid), ...services.map((s) => s.expectedListener).filter(Boolean), 1436];
const procJson = ps(`$ids=${pids.join(',')}; $rows=@(); foreach($id in $ids){$p=Get-Process -Id $id -ErrorAction SilentlyContinue; if($p){$rows += [pscustomobject]@{pid=$p.Id;name=$p.ProcessName;start=$p.StartTime.ToString('yyyy-MM-ddTHH:mm:ss.fff')}}}; $rows | Sort-Object pid | ConvertTo-Json -Compress`);
const procs = JSON.parse(procJson || '[]');
const procList = Array.isArray(procs) ? procs : [procs];
const listenerText = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' });
const watchedPorts = [8080, 8081, 8085, 8086, 8088, 8083, 8082, 8087, 8084, 1380, 14312, 5173, 5415, 9420, 18888, 15173, 18081, 18083];
const listeners = [];
for (const line of listenerText.split(/\r?\n/)) {
  const cols = line.trim().split(/\s+/);
  if (cols.length < 5 || cols[0] !== 'TCP' || cols[3] !== 'LISTENING') continue;
  const local = cols[1];
  const idx = local.lastIndexOf(':');
  if (idx < 0) continue;
  const port = Number(local.slice(idx + 1));
  if (watchedPorts.includes(port)) listeners.push({ addr: local.slice(0, idx), port, pid: Number(cols[4]) });
}

// 容器栈状态（只读）
let composePs = { text: null, error: null, count: 0, healthy: 0, names: [] };
try {
  const text = execFileSync('docker', ['compose', '-p', 'minsheng-handover', 'ps', '--all'], { encoding: 'utf8', cwd: ROOT });
  composePs.text = text;
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  composePs.count = lines.length - (lines[0] && /NAME/.test(lines[0]) ? 1 : 0);
  composePs.healthy = lines.filter((l) => /\(healthy\)/.test(l)).length;
  composePs.names = lines.slice(1).map((l) => l.split(/\s+/)[0]);
} catch (e) { composePs.error = String((e && e.message) || e); }
let dockerPs = null;
try { dockerPs = execFileSync('docker', ['ps', '-a', '--format', '{{.Names}}|{{.Status}}'], { encoding: 'utf8' }).trim(); } catch (e) { dockerPs = String((e && e.message) || e); }

const stackReadyFile = path.resolve(ROOT, 'docs/qa/w156-8.3b-container-walk-20261221/impl/STACK-READY.txt');
const stackReady = fs.existsSync(stackReadyFile)
  ? { exists: true, mtime: fs.statSync(stackReadyFile).mtime.toISOString(), content: fs.readFileSync(stackReadyFile, 'utf8') }
  : { exists: false };

async function probe(name, url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const buf = Buffer.from(await res.arrayBuffer());
    return { url, status: res.status, bytes: buf.length, sha256: sha(buf), contentType: res.headers.get('content-type') };
  } catch (e) { return { url, error: String((e && e.message) || e) }; }
}
const probed = {
  h5_15173: await probe('h5-15173', 'http://127.0.0.1:15173/'),
  gw_18081_captcha: await probe('gw-18081', 'http://127.0.0.1:18081/api/v1/acc/captcha'),
  host_5173: await probe('host-5173', 'http://127.0.0.1:5173/'),
};

// MP dist 基线/现状
function walkFiles(d, base, out = []) {
  if (!fs.existsSync(d)) return out;
  for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walkFiles(p, base, out);
    else { const b = fs.readFileSync(p); out.push({ path: path.relative(base, p).replace(/\\/g, '/'), bytes: b.length, sha256: sha(b) }); }
  }
  return out;
}
const mpDir = path.resolve(ROOT, 'apps/miniprogram/dist/build/mp-weixin');
const mpNow = walkFiles(mpDir, mpDir);
const keyFiles = ['app.json', 'app.js', 'project.config.json', 'common/vendor.js'];
const keyShas = Object.fromEntries(keyFiles.map((k) => [k, fs.existsSync(path.join(mpDir, k)) ? sha(fs.readFileSync(path.join(mpDir, k))) : null]));
const baselineFile = path.resolve(ROOT, '.tmp/w156/before/dist-files.json');
let mpBaselineCompare = null;
if (fs.existsSync(baselineFile)) {
  const all = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
  const baseMp = all.filter((f) => f.path.startsWith('build/mp-weixin/'));
  const same = baseMp.length === mpNow.length && baseMp.every((f, i) => f.path === `build/mp-weixin/${mpNow[i].path}` && f.sha256 === mpNow[i].sha256 && f.bytes === mpNow[i].bytes);
  mpBaselineCompare = { baselineFiles: baseMp.length, baselineBytes: baseMp.reduce((s, f) => s + f.bytes, 0), identical: same };
}
const newBuildDir = path.resolve(ROOT, '.tmp/w156/mp-18081');
let newBuild = null;
if (fs.existsSync(newBuildDir)) {
  const files = walkFiles(newBuildDir, newBuildDir);
  let g18081 = 0; let g8081 = 0;
  for (const f of files) {
    if (!/\.(js|json|wxml|wxss)$/.test(f.path)) continue;
    const txt = fs.readFileSync(path.join(newBuildDir, f.path), 'utf8');
    g18081 += (txt.match(/127\.0\.0\.1:18081/g) || []).length;
    g8081 += (txt.match(/127\.0\.0\.1:8081|localhost:8081/g) || []).length;
  }
  newBuild = { dir: '.tmp/w156/mp-18081', files: files.length, bytes: files.reduce((s, f) => s + f.bytes, 0), occurrences18081: g18081, occurrences8081: g8081, keyShas: Object.fromEntries(keyFiles.map((k) => [k, fs.existsSync(path.join(newBuildDir, k)) ? sha(fs.readFileSync(path.join(newBuildDir, k))) : null])) };
}

const repo = {
  head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
  porcelainLines: execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).length,
  logHead: execFileSync('git', ['log', '-1', '--format=%H %ci %s'], { cwd: ROOT, encoding: 'utf8' }).trim(),
};
const taskLines = fs.readFileSync(path.resolve(ROOT, 'openspec/changes/add-handover-package-and-perf-dashboard/tasks.md'), 'utf8').split(/\r?\n/);
const taskIndex = taskLines.findIndex((l) => /^\s*- \[.\] 4\.2/.test(l));
const taskLine = taskIndex >= 0 ? `line ${taskIndex + 1}: ${taskLines[taskIndex]}` : null;

const devtoolsJson = ps(`$p=@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '*微信web开发者工具*' }); @{count=$p.Count; pids=@($p | ForEach-Object {$_.ProcessId} | Sort-Object); names=@($p | ForEach-Object {$_.Name} | Sort-Object -Unique)} | ConvertTo-Json -Compress`);
const devtools = JSON.parse(devtoolsJson || '{}');

const backend = services.map((s) => {
  const p = procList.find((x) => x.pid === s.pid) || null;
  const ls = listeners.filter((l) => l.port === s.port);
  const all = listeners.filter((l) => l.port === s.port);
  return {
    ...s, present: !!p, processName: p && p.name, startTime: p && p.start,
    listenerPids: [...new Set(all.map((l) => l.pid))], listening: ls.length > 0,
    expectedListenerPresent: s.expectedListener ? !!procList.find((x) => x.pid === s.expectedListener) : null,
  };
});
const result = {
  task: 'W156 8.3b 容器内八主线走查·第一部分（01–07 + 容器内演示登录）',
  phase, at, atLocal: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) + '+08:00',
  backend, h5Pid1436: procList.find((p) => p.pid === 1436) || null, listeners,
  compose: { count: composePs.count, healthy: composePs.healthy, names: composePs.names, error: composePs.error, textFile: `compose-ps-${phase}.txt` },
  dockerPs, stackReady, probed, mpDist: { files: mpNow.length, bytes: mpNow.reduce((s, f) => s + f.bytes, 0), keyShas, baselineCompare: mpBaselineCompare },
  mpNewBuild: newBuild, repo, tasksLine42: taskLine,
  devtoolsProcesses: { count: devtools.count, pids: devtools.pids || [], names: devtools.names || [] },
  port9420: listeners.filter((l) => l.port === 9420), port18888: listeners.filter((l) => l.port === 18888),
  port5415: listeners.filter((l) => l.port === 5415),
  note: '只读快照；未启动/停止/修改任何后端、容器或源码。',
};
fs.mkdirSync(OUT, { recursive: true });
if (composePs.text !== null) fs.writeFileSync(path.join(OUT, `compose-ps-${phase}.txt`), composePs.text);
const file = path.join(OUT, `env-${phase}.json`);
fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
const summary = {
  phase, at, atLocal: result.atLocal,
  backend: backend.map((b) => `${b.svc}:pid=${b.pid}:${b.startTime || 'MISSING'}:${b.listening ? 'LISTEN' : 'DOWN'}:listener=${b.listenerPids.join(',')}`),
  h5Pid1436: result.h5Pid1436, probed,
  compose: { count: composePs.count, healthy: composePs.healthy, names: composePs.names, error: composePs.error },
  stackReady: { exists: stackReady.exists, mtime: stackReady.mtime, firstLine: (stackReady.content || '').split(/\r?\n/)[0] },
  mpDist: result.mpDist, mpNewBuild: newBuild, repo, tasksLine42: taskLine,
  devtools: result.devtoolsProcesses, port9420: result.port9420, port18888: result.port18888, port5415: result.port5415,
};
fs.writeFileSync(path.join(OUT, `env-${phase}.txt`), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
console.log('written', file);
