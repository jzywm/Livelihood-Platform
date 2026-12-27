// W141 收尾只读检查：核对后端/H5 PID与启动时间、9420/18888、tasks 4.2、HEAD。
// 不请求业务接口、不登录、不重启/停止任何进程、不修改证据目录以外的文件。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(OUT, '../../..');
const at = new Date().toISOString();
const atLocal = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai', hour12: false });

const ps = (script) =>
  execFileSync(
    'powershell',
    ['-NoProfile', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`],
    { encoding: 'utf8' },
  ).trim();

const expected = [
  { svc: 'acc', pid: 13332, port: 8080, start: '2026-12-20T15:40:17.743' },
  { svc: 'gateway', pid: 11220, port: 8081, start: '2026-12-20T11:42:01.513' },
  { svc: 'cred', pid: 6700, port: 8085, start: '2026-12-20T11:06:28.775' },
  { svc: 'prod', pid: 14120, port: 8086, start: '2026-12-20T09:56:53.852' },
  { svc: 'profile', pid: 8520, port: 8088, start: '2026-12-20T09:57:58.037' },
  { svc: 'aicore', pid: 4072, port: 8083, start: '2026-12-20T09:59:17.248' },
  { svc: 'assist', pid: 8760, port: 8082, start: '2026-12-20T09:59:30.822' },
  { svc: 'trade', pid: 11608, port: 8087, start: '2026-12-20T09:59:41.142' },
  { svc: 'delivery', pid: 11852, port: 8084, start: '2026-12-20T10:00:46.648' },
  { svc: 'h5', pid: 1436, port: 5173, start: '2026-12-20T11:56:45.049' },
];
const ids = [...expected.map((x) => x.pid), 1380, 14312];
const procJson = ps(
  `$ids=${ids.join(',')}; $rows=@(); foreach($id in $ids){$p=Get-Process -Id $id -ErrorAction SilentlyContinue; if($p){$rows += [pscustomobject]@{pid=$p.Id;name=$p.ProcessName;start=$p.StartTime.ToString('yyyy-MM-ddTHH:mm:ss.fff')}}}; $rows | Sort-Object pid | ConvertTo-Json -Compress`,
);
const procs = JSON.parse(procJson || '[]');
const procList = Array.isArray(procs) ? procs : [procs];
const procByPid = new Map(procList.map((p) => [p.pid, p]));

const services = expected.map((e) => {
  const p = procByPid.get(e.pid);
  return {
    svc: e.svc,
    expectedPid: e.pid,
    port: e.port,
    running: Boolean(p),
    actualPid: p?.pid ?? null,
    name: p?.name ?? null,
    expectedStart: e.start,
    actualStart: p?.start ?? null,
    pidSame: p?.pid === e.pid,
    startSame: p?.start === e.start,
  };
});

const netstat = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' });
const watcher = new Set([8080, 8081, 8082, 8083, 8084, 8085, 8086, 8087, 8088, 5173, 9420, 18888, 1380, 14312]);
const listeners = [];
for (const line of netstat.split(/\r?\n/)) {
  const c = line.trim().split(/\s+/);
  if (c.length < 5 || c[0] !== 'TCP' || c[3] !== 'LISTENING') continue;
  const i = c[1].lastIndexOf(':');
  if (i < 0) continue;
  const port = Number(c[1].slice(i + 1));
  if (watcher.has(port)) listeners.push({ addr: c[1].slice(0, i), port, pid: Number(c[4]) });
}

const devtools = ps(
  `$p=Get-Process | Where-Object {$_.ProcessName -match 'wechatdevtools|微信开发者工具'} | Select-Object Id,ProcessName,StartTime; $p | ConvertTo-Json -Compress`,
);
let devtoolsProcs = [];
if (devtools) {
  const x = JSON.parse(devtools);
  devtoolsProcs = Array.isArray(x) ? x : [x];
}

const h5File = path.resolve(ROOT, '成果/06-启动包/h5/index.html');
const h5Buf = fs.readFileSync(h5File);
const h5 = {
  file: '成果/06-启动包/h5/index.html',
  bytes: h5Buf.length,
  sha256: crypto.createHash('sha256').update(h5Buf).digest('hex'),
  mtime: fs.statSync(h5File).mtime.toISOString(),
};
let h5Http = null;
try {
  const res = await fetch('http://127.0.0.1:5173/', { signal: AbortSignal.timeout(10000) });
  h5Http = { status: res.status, ok: res.ok };
  await res.body?.cancel();
} catch (e) {
  h5Http = { error: String(e) };
}

const tasksPath = path.resolve(ROOT, 'openspec/changes/add-handover-package-and-perf-dashboard/tasks.md');
const tasksLine41 = fs.readFileSync(tasksPath, 'utf8').split(/\r?\n/)[40];
const tasks42Unchecked = /^\s*-\s*\[ \]\s*4\.2\b/.test(tasksLine41);
const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();

const result = {
  task: 'W141 收尾只读状态检查',
  at,
  atLocal,
  services,
  allServicesPidStartSame: services.every((s) => s.running && s.pidSame && s.startSame),
  listeners,
  listener9420: listeners.filter((l) => l.port === 9420),
  listener18888: listeners.filter((l) => l.port === 18888),
  devtoolsProcesses: devtoolsProcs,
  h5,
  h5Http,
  tasks: {
    file: 'openspec/changes/add-handover-package-and-perf-dashboard/tasks.md',
    line: 41,
    text: tasksLine41.trim(),
    task42Unchecked: tasks42Unchecked,
  },
  head,
};
fs.writeFileSync(path.join(OUT, 'final-state.json'), JSON.stringify(result, null, 2) + '\n', 'utf8');

const lines = [
  'W141 收尾只读状态检查',
  `at=${at} (${atLocal} Asia/Shanghai)`,
  `allServicesPidStartSame=${result.allServicesPidStartSame}`,
  ...services.map((s) => `  ${s.svc}: pid=${s.actualPid} start=${s.actualStart} port=${s.port} same=${s.running && s.pidSame && s.startSame}`),
  `listeners=${listeners.map((l) => `${l.addr}:${l.port}#${l.pid}`).join(', ')}`,
  `listener9420=${JSON.stringify(result.listener9420)}`,
  `listener18888=${JSON.stringify(result.listener18888)}`,
  `devtoolsProcesses=${devtoolsProcs.length}`,
  `h5: bytes=${h5.bytes} sha256=${h5.sha256} mtime=${h5.mtime} http=${JSON.stringify(h5Http)}`,
  `HEAD=${head}`,
  `tasks.md:41=${tasksLine41.trim().slice(0, 80)}${tasksLine41.trim().length > 80 ? '…' : ''}`,
  `tasks42Unchecked=${tasks42Unchecked}`,
];
fs.writeFileSync(path.join(OUT, 'final-state.txt'), lines.join('\n') + '\n', 'utf8');
console.log(lines.join('\n'));
if (!result.allServicesPidStartSame) process.exitCode = 2;
if (result.listener9420.length || result.listener18888.length || devtoolsProcs.length) process.exitCode = 3;
if (!tasks42Unchecked) process.exitCode = 4;
