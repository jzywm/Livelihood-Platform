// W141 环境快照（只读）：node snapshot.mjs before|after
// 只查询进程/端口/5173 内容/网关路由/DevTools 进程，不启动、停止或修改任何服务。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(OUT, '../../..');
const phaseArg = process.argv[2];
const phase = ['before', 'after', 'before-devtools', 'after-devtools'].includes(phaseArg)
  ? phaseArg
  : 'before';
const at = new Date().toISOString();

const ps = (script) =>
  execFileSync(
    'powershell',
    ['-NoProfile', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`],
    { encoding: 'utf8' },
  ).trim();

const services = [
  { svc: 'acc', pid: 13332, port: 8080 },
  { svc: 'gateway', pid: 11220, port: 8081 },
  { svc: 'cred', pid: 6700, port: 8085 },
  { svc: 'prod', pid: 14120, port: 8086 },
  { svc: 'profile', pid: 8520, port: 8088 },
  { svc: 'aicore', pid: 4072, port: 8083 },
  { svc: 'assist', pid: 8760, port: 8082 },
  { svc: 'trade', pid: 11608, port: 8087 },
  { svc: 'delivery', pid: 11852, port: 8084 },
];
const pids = [...services.map((s) => s.pid), 1380, 14312, 1436];

const procJson = ps(
  `$ids=${pids.join(',')}; $rows=@(); foreach($id in $ids){$p=Get-Process -Id $id -ErrorAction SilentlyContinue; if($p){$rows += [pscustomobject]@{pid=$p.Id;name=$p.ProcessName;start=$p.StartTime.ToString('yyyy-MM-ddTHH:mm:ss.fff')}}}; $rows | Sort-Object pid | ConvertTo-Json -Compress`,
);
const procs = JSON.parse(procJson || '[]');
const procList = Array.isArray(procs) ? procs : [procs];

const listenerText = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' });
const listeners = [];
const watchedPorts = [8080, 8081, 8085, 8086, 8088, 8083, 8082, 8087, 8084, 1380, 14312, 5173, 9420, 18888, 5415];
for (const line of listenerText.split(/\r?\n/)) {
  const cols = line.trim().split(/\s+/);
  if (cols.length < 5 || cols[0] !== 'TCP' || cols[3] !== 'LISTENING') continue;
  const local = cols[1];
  const idx = local.lastIndexOf(':');
  if (idx < 0) continue;
  const port = Number(local.slice(idx + 1));
  if (watchedPorts.includes(port)) {
    listeners.push({ addr: local.slice(0, idx), port, pid: Number(cols[4]) });
  }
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
  h5.http = {
    url: 'http://127.0.0.1:5173/',
    status: res.status,
    size: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  };
} catch (e) {
  h5.http = { error: String((e && e.message) || e) };
}

let routes = null;
try {
  const r = await fetch('http://127.0.0.1:8081/gateway/routes');
  const j = await r.json();
  routes = {
    status: r.status,
    count: (j.routes || []).length,
    allReady: (j.routes || []).every((x) => x.ready === true),
    timeouts: Object.fromEntries((j.routes || []).map((x) => [x.id, x.timeout])),
    raw: j,
  };
} catch (e) {
  routes = { error: String((e && e.message) || e) };
}

const devtoolsJson = ps(
  `$p=@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '*微信web开发者工具*' }); @{count=$p.Count; pids=@($p | ForEach-Object {$_.ProcessId} | Sort-Object); names=@($p | ForEach-Object {$_.Name} | Sort-Object -Unique)} | ConvertTo-Json -Compress`,
);
const devtools = JSON.parse(devtoolsJson || '{}');

const repo = {
  head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
  porcelainLines: execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean).length,
};

const backend = services.map((s) => {
  const p = procList.find((x) => x.pid === s.pid) || null;
  const ls = listeners.filter((l) => l.port === s.port);
  const listenerProcesses = ls.map((l) => {
    const lp = procList.find((x) => x.pid === l.pid) || null;
    return {
      pid: l.pid,
      present: !!lp,
      processName: lp && lp.name,
      startTime: lp && lp.start,
    };
  });
  return {
    ...s,
    present: !!p,
    processName: p && p.name,
    startTime: p && p.start,
    listenerPids: [...new Set(ls.map((l) => l.pid))],
    listenerProcesses,
    listening: ls.length > 0,
  };
});

const result = {
  task: 'W146 07 AI 助手线复走（H5 + 微信开发者工具）',
  phase,
  at,
  atLocal: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }) + '+08:00',
  backend,
  h5Pid1436: procList.find((p) => p.pid === 1436) || null,
  listeners,
  h5,
  routes,
  repo,
  devtoolsProcesses: { count: devtools.count, pids: devtools.pids || [], names: devtools.names || [] },
  port9420: listeners.filter((l) => l.port === 9420),
  port18888: listeners.filter((l) => l.port === 18888),
  note: '只读快照；未启动/停止/修改任何后端。',
};

const file = path.join(OUT, 'env', `env-${phase}.json`);
fs.writeFileSync(file, JSON.stringify(result, null, 2));
console.log(
  JSON.stringify(
    {
      phase,
      at,
      atLocal: result.atLocal,
      backend: backend.map(
        (b) =>
          `${b.svc}:pid=${b.pid}:${b.startTime || 'MISSING'}:${b.listening ? 'LISTEN' : 'DOWN'}:listener=${b.listenerPids.join(',')}`,
      ),
      h5Pid: result.h5Pid1436,
      h5: h5.http,
      routes: { count: routes.count, allReady: routes.allReady, timeouts: routes.timeouts },
      devtools: result.devtoolsProcesses,
      port9420: result.port9420,
      port18888: result.port18888,
      repo,
    },
    null,
    2,
  ),
);
console.log('written', file);
