#!/usr/bin/env node
/**
 * 清理 DSH 浏览器抓取 worker 残留。
 *
 * 背景（2026-12-23 实测）：DSH 桌面端每次浏览器截图/录屏会派生一对子进程
 *   cdp-cast-worker.mjs（抓取本体）+ dsh-subprocess-local/runner.js（包装层）。
 * 正常收尾会自行退出；未调用 browser_close 时会残留。当天累计 198 对、
 * 约 11.5 GiB，占全机可用内存的绝大部分。
 *
 * 用法：
 *   node scripts/cleanup-dsh-browser-workers.mjs                # 演练，只报告
 *   node scripts/cleanup-dsh-browser-workers.mjs --apply        # 实际清理
 *   node scripts/cleanup-dsh-browser-workers.mjs --apply --min-age 30
 *
 * 安全边界（不可放宽）：
 *   - 只处理命令行含 cdp-cast-worker.mjs 的进程；
 *   - 跳过 runner.js 包装层、host.js、Electron 主进程、renderer/gpu/utility/connector；
 *   - 默认只处理存在超过 60 分钟的，避免杀掉正在进行的截图；
 *   - 不结束任何非 DSH 进程（java/node/docker/devtools 不碰）。
 */
import { execFileSync } from 'node:child_process';
import os from 'node:os';

const argv = process.argv.slice(2);
const apply = argv.includes('--apply');
const gi = (b) => (b / 1073741824).toFixed(4);

const ageIdx = argv.indexOf('--min-age');
const minAge = ageIdx >= 0 ? Number(argv[ageIdx + 1]) : 60;
if (Number.isNaN(minAge) || minAge < 5) {
  console.error('--min-age 必须是 ≥5 的分钟数');
  process.exit(2);
}

const ps = [
  "$ErrorActionPreference='Stop'",
  '$now=Get-Date',
  '$rows=@()',
  'foreach($p in Get-CimInstance Win32_Process -Filter "Name=\'DSH NEXT.exe\'"){',
  '  $cl=$p.CommandLine',
  '  if(-not $cl){continue}',
  "  if(-not $cl.Contains('cdp-cast-worker.mjs')){continue}",
  "  if($cl.Contains('dsh-subprocess-local') -and $cl.Contains('runner.js')){continue}",
  '  $age=[math]::Round(($now-$p.CreationDate).TotalMinutes)',
  '  $rows+=[pscustomobject]@{pid=$p.ProcessId;ageMin=$age;mb=[math]::Round($p.WorkingSetSize/1MB,1)}',
  '}',
  'ConvertTo-Json -Compress -InputObject @($rows)',
].join('\n');

const parse = (s) => {
  const t = s.replace(/^\uFEFF/, '').trim();
  if (!t) return [];
  const v = JSON.parse(t);
  return Array.isArray(v) ? v : [v];
};

let rows = [];
try {
  rows = parse(execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
} catch (e) {
  console.error('枚举失败：', e.message);
  process.exit(1);
}

const stale = rows.filter((r) => r.ageMin >= minAge);
const totalMB = rows.reduce((s, r) => s + r.mb, 0);
const staleMB = stale.reduce((s, r) => s + r.mb, 0);

const before = os.freemem();
if (argv.includes('--json')) {
  console.log(JSON.stringify({
    minAge,
    cast: rows.length,
    totalMB: Number(totalMB.toFixed(1)),
    stale: stale.length,
    staleMB: Number(staleMB.toFixed(1)),
    freememGiB: Number(gi(before)),
  }));
  if (!apply) process.exit(0);
}
if (!argv.includes('--json')) {
  console.log(`cast worker 在位 ${rows.length} 个 / ${totalMB.toFixed(1)} MiB；其中 ≥${minAge} 分钟 ${stale.length} 个 / ${staleMB.toFixed(1)} MiB`);
  console.log(`清理前 freemem = ${gi(before)} GiB`);
}

if (!apply) {
  if (!argv.includes('--json')) console.log('（演练模式，未结束任何进程；加 --apply 才实际清理）');
  if (stale.length && !argv.includes('--json')) {
    console.log('将清理：' + stale.slice(0, 10).map((r) => `pid=${r.pid}/${r.ageMin}min`).join(' ') + (stale.length > 10 ? ` …共 ${stale.length} 个` : ''));
  }
  process.exit(0);
}

let killed = 0;
let failed = 0;
for (const r of stale) {
  try {
    execFileSync('taskkill', ['/PID', String(r.pid), '/F'], { stdio: 'ignore' });
    killed += 1;
  } catch {
    failed += 1;
  }
}

await new Promise((res) => setTimeout(res, 15000));
const after = os.freemem();
console.log(`已结束 ${killed} 个（失败 ${failed}）`);
console.log(`清理后 freemem = ${gi(after)} GiB，回收 ${gi(after - before)} GiB`);
process.exit(failed > 0 && killed === 0 ? 1 : 0);
