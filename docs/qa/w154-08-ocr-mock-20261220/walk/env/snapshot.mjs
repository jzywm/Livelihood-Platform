// W155 环境快照（只读）：node env/snapshot.mjs before|after
// 只查询进程/端口/H5 内容/网关路由/aicore health+openapi/日志行数/DevTools 进程；不启停或修改任何服务。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(OUT, '../../../../..');
const phase = ['before', 'after', 'before-devtools', 'after-devtools'].includes(process.argv[2]) ? process.argv[2] : 'before';
const at = new Date().toISOString();
const ps = (script) => execFileSync('powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`], { encoding: 'utf8' }).trim();

const services = [
  { svc: 'acc', pid: 13332, port: 8080 },
  { svc: 'gateway', pid: 11220, port: 8081 },
  { svc: 'cred', pid: 6700, port: 8085 },
  { svc: 'prod', pid: 14120, port: 8086 },
  { svc: 'profile', pid: 8520, port: 8088 },
  { svc: 'aicore', pid: 14068, port: 8083, expectedListener: 12588 },
  { svc: 'assist', pid: 8760, port: 8082, expectedListener: 14312 },
  { svc: 'trade', pid: 11608, port: 8087 },
  { svc: 'delivery', pid: 11852, port: 8084 },
];
const pids = [...services.map((s) => s.pid), ...services.map((s) => s.expectedListener).filter(Boolean), 1436];
const procJson = ps(`$ids=${pids.join(',')}; $rows=@(); foreach($id in $ids){$p=Get-Process -Id $id -ErrorAction SilentlyContinue; if($p){$rows += [pscustomobject]@{pid=$p.Id;name=$p.ProcessName;start=$p.StartTime.ToString('yyyy-MM-ddTHH:mm:ss.fff')}}}; $rows | Sort-Object pid | ConvertTo-Json -Compress`);
const procs = JSON.parse(procJson || '[]');
const procList = Array.isArray(procs) ? procs : [procs];
const listenerText = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' });
const watchedPorts = [8080, 8081, 8085, 8086, 8088, 8083, 8082, 8087, 8084, 1380, 14312, 5173, 9420, 18888, 5415];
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

const h5File = path.resolve(ROOT, '成果/06-启动包/h5/index.html');
const h5Buf = fs.readFileSync(h5File);
const h5 = {
  file: '成果/06-启动包/h5/index.html',
  size: h5Buf.length,
  sha256: crypto.createHash('sha256').update(h5Buf).digest('hex'),
  mtime: fs.statSync(h5File).mtime.toISOString(),
};
try {
  const res = await fetch('http://127.0.0.1:5173/');
  const buf = Buffer.from(await res.arrayBuffer());
  h5.http = { url: 'http://127.0.0.1:5173/', status: res.status, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
} catch (e) { h5.http = { error: String((e && e.message) || e) }; }

let aicore = {};
try {
  const h = await fetch('http://127.0.0.1:8083/health');
  aicore.health = { status: h.status, body: await h.text() };
} catch (e) { aicore.health = { error: String((e && e.message) || e) }; }
try {
  const o = await fetch('http://127.0.0.1:8083/openapi.json');
  const j = await o.json();
  const paths = Object.keys(j.paths || {});
  aicore.openapi = {
    status: o.status, pathCount: paths.length, paths,
    mockOssPresent: paths.some((p) => p.includes('mock-oss')),
    ocrPaths: paths.filter((p) => p.includes('/aicore/ocr') || p.includes('/aicore/tasks')),
  };
} catch (e) { aicore.openapi = { error: String((e && e.message) || e) }; }
const logFile = path.resolve(ROOT, '.tmp/handover-launch/logs/aicore.log');
const logText = fs.readFileSync(logFile, 'utf8');
const logLines = logText.split(/\r?\n/);
if (logLines[logLines.length - 1] === '') logLines.pop();
aicore.log = {
  file: '.tmp/handover-launch/logs/aicore.log',
  lines: logLines.length,
  mtime: fs.statSync(logFile).mtime.toISOString(),
  startupEvidence: logLines.map((l, i) => ({ line: i + 1, text: l })).filter((x) => /mock 对象存储替身已启用|任务执行器已启动|不是真实 OSS|provider=mock/.test(x.text)).slice(-8),
};

let routes = null;
try {
  const r = await fetch('http://127.0.0.1:8081/gateway/routes');
  const j = await r.json();
  routes = { status: r.status, count: (j.routes || []).length, allReady: (j.routes || []).every((x) => x.ready === true), timeouts: Object.fromEntries((j.routes || []).map((x) => [x.id, x.timeout])) };
} catch (e) { routes = { error: String((e && e.message) || e) }; }
const devtoolsJson = ps(`$p=@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '*微信web开发者工具*' }); @{count=$p.Count; pids=@($p | ForEach-Object {$_.ProcessId} | Sort-Object); names=@($p | ForEach-Object {$_.Name} | Sort-Object -Unique)} | ConvertTo-Json -Compress`);
const devtools = JSON.parse(devtoolsJson || '{}');
const repo = {
  head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
  porcelainLines: execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).length,
};
const taskLines = fs.readFileSync(path.resolve(ROOT, 'openspec/changes/add-handover-package-and-perf-dashboard/tasks.md'), 'utf8').split(/\r?\n/);
const taskIndex = taskLines.findIndex((l) => /^\s*- \[.\] 4\.2/.test(l));
const taskLine = taskIndex >= 0 ? `line ${taskIndex + 1}: ${taskLines[taskIndex]}` : null;

const backend = services.map((s) => {
  const p = procList.find((x) => x.pid === s.pid) || null;
  const ls = listeners.filter((l) => l.port === s.port);
  return {
    ...s,
    present: !!p, processName: p && p.name, startTime: p && p.start,
    listenerPids: [...new Set(ls.map((l) => l.pid))], listening: ls.length > 0,
    expectedListenerPresent: s.expectedListener ? !!procList.find((x) => x.pid === s.expectedListener) : null,
  };
});
const result = {
  task: 'W155 08 商户 OCR mock 闭环两端页面级复走',
  phase, at, atLocal: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) + '+08:00',
  backend, h5Pid1436: procList.find((p) => p.pid === 1436) || null, listeners, h5, aicore, routes, repo,
  tasksLine42: taskLine,
  devtoolsProcesses: { count: devtools.count, pids: devtools.pids || [], names: devtools.names || [] },
  port9420: listeners.filter((l) => l.port === 9420),
  port18888: listeners.filter((l) => l.port === 18888),
  port5415: listeners.filter((l) => l.port === 5415),
  note: '只读快照；未启动/停止/修改任何后端。',
};
const file = path.join(OUT, `env-${phase}.json`);
fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
const summary = {
  phase, at, atLocal: result.atLocal,
  backend: backend.map((b) => `${b.svc}:pid=${b.pid}:${b.startTime || 'MISSING'}:${b.listening ? 'LISTEN' : 'DOWN'}:listener=${b.listenerPids.join(',')}`),
  h5Pid: result.h5Pid1436, h5: h5.http, routes: { count: routes && routes.count, allReady: routes && routes.allReady },
  aicore: { health: aicore.health, openapi: aicore.openapi, logLines: aicore.log.lines },
  devtools: result.devtoolsProcesses, port9420: result.port9420, port18888: result.port18888, port5415: result.port5415,
  repo, tasksLine42: taskLine,
};
fs.writeFileSync(path.join(OUT, `env-${phase}.txt`), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
console.log('written', file);
