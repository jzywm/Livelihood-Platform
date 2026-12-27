#!/usr/bin/env node
// D2 MP 页面图册采集脚本（W236）。
// 只使用 Node 内置模块 + .tmp/mp-audit 下已安装的 miniprogram-automator。
// 默认只连接已由操作者打开的开发者工具（ws://127.0.0.1:9420），不自动启动/关闭工具，不构建。

import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '../../..');
const AUTOMATOR_DIR = path.join(ROOT, '.tmp/mp-audit/node_modules/miniprogram-automator');
const AUTOMATOR_PKG = path.join(AUTOMATOR_DIR, 'package.json');
const MEM_SCRIPT = path.join(ROOT, '.tmp/memprobe/mem.ps1');
const PROJECT_CONFIG = path.join(ROOT, 'apps/miniprogram/dist/build/mp-weixin/project.config.json');
const DEFAULT_OUT = path.join(ROOT, 'docs/qa/d2-mp-page-gallery-20261226/mp');
const VIEWPORT = { width: 375, height: 812, device: 'iPhone X' };
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WAIT_MS = 15000;
const POLL_MS = 500;
const DEFAULT_MEM_FLOOR_GI = 4.0;
const HARD_MEM_FLOOR_GI = 2.5;
const PORTS = [
  { name: 'acc', port: 8080 },
  { name: 'gateway', port: 8081 },
  { name: 'assist', port: 8082 },
  { name: 'aicore', port: 8083 },
  { name: 'delivery', port: 8084 },
  { name: 'cred', port: 8085 },
  { name: 'prod', port: 8086 },
  { name: 'trade', port: 8087 },
  { name: 'profile', port: 8088 },
];

// mine 页钱包流水按「执行当月」生成 from/to（mine-data.ts 的 recentMonths(now) → toMonthRange）。
// 这里同一时刻算一次，避免写死 2026-12；跨月执行不会拿错月份。D1 在 2026-12 实测为 12-01/12-31。
function currentMonthRange(now = new Date()) {
  const year = now.getFullYear();
  const monthIndex = now.getMonth();
  const month = String(monthIndex + 1).padStart(2, '0');
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  return { from: `${year}-${month}-01`, to: `${year}-${month}-${String(lastDay).padStart(2, '0')}` };
}
const CURRENT_MONTH_RANGE = currentMonthRange();

// 14 个业务页，顺序沿用 D1 页面图册；pages/dev/states/index 不在其中。
// tab 字段只标注是否属于 tabBar 分类；采集统一用 reLaunch（支持 tabBar 页），
// 避免 switchTab 命中的目标页已在栈顶时不重新触发 onLoad/首屏请求。
// network 的 query 为必需子集：实际 URL 可以多参数，但不能少列出的参数。
const PLANS = [
  {
    seq: '01', page: 'home', route: '/pages/home/index', tab: true, query: {}, expectedState: 'normal',
    expectedText: ['首页', '快捷入口', '为你推荐'],
    dom: [
      { name: 'data-entry', marker: 'data-entry=', min: 4, max: 4 },
      { name: 'data-goods-entry', marker: 'data-goods-entry=', min: 2, max: 2 },
      { name: 'data-recommend-mode', marker: 'data-recommend-mode', min: 1 },
    ],
    network: [
      { method: 'POST', path: '/api/v1/assist/recommend', status: 200 },
      { method: 'GET', path: '/api/v1/cred/redblack', query: { page: '1', pageSize: '5', listType: 'RED', type: 'MERCHANT' }, status: 200 },
      { method: 'GET', path: '/api/v1/acc/me', status: 200 },
    ],
  },
  {
    seq: '02', page: 'shops', route: '/pages/shops/index', tab: true, query: {}, expectedState: 'normal',
    expectedText: ['找好店'],
    dom: [{ name: 'shop-card[data-merchant-id]', marker: 'data-merchant-id=', min: 20, max: 20 }],
    network: [{ method: 'GET', path: '/api/v1/cred/merchants', query: { page: '1', pageSize: '20' }, status: 200 }],
  },
  {
    seq: '03', page: 'rankings', route: '/pages/rankings/index', tab: true, query: {}, expectedState: 'normal',
    expectedText: ['红黑榜', '共 21 条'],
    dom: [{ name: 'data-subject-id', marker: 'data-subject-id=', min: 1 }],
    network: [{ method: 'GET', path: '/api/v1/cred/redblack', query: { page: '1', pageSize: '20', type: 'MERCHANT', listType: 'RED' }, status: 200 }],
  },
  {
    seq: '04', page: 'mine', route: '/pages/mine/index', tab: true, query: {}, expectedState: 'normal',
    expectedText: ['我的信用分', '钱包流水', '记账汇总'],
    dom: [
      { name: 'data-region=score', marker: 'data-region="score"', min: 1, max: 1 },
      { name: 'data-region=summary', marker: 'data-region="summary"', min: 1, max: 1 },
      { name: 'data-region=flows-list', marker: 'data-region="flows-list"', min: 1, max: 1 },
    ],
    network: [
      { method: 'GET', path: '/api/v1/cred/score/mine', status: 200 },
      { method: 'GET', path: '/api/v1/acc/wallet/summary', status: 200 },
      { method: 'GET', path: '/api/v1/acc/wallet/flows', query: { page: '1', pageSize: '20', ...CURRENT_MONTH_RANGE }, status: 200 },
    ],
  },
  {
    seq: '05', page: 'login', route: '/pages/login/index', tab: false, query: {}, expectedState: 'normal',
    expectedText: ['登录', '手机号', '人机验证'],
    dom: [
      { name: 'login__input', marker: 'login__input', min: 1 },
      { name: 'login__title', marker: 'login__title', min: 1 },
      { name: 'login__ghost', marker: 'login__ghost', min: 1 },
    ],
    network: [{ method: 'GET', path: '/api/v1/acc/captcha', query: { type: 'IMAGE' }, status: 200 }],
  },
  {
    seq: '06', page: 'shop-detail', route: '/pages/shop/detail', tab: false, query: { merchantId: 'm_2001' }, expectedState: 'normal',
    expectedText: ['一店一档', '店铺编号 m_2001'],
    dom: [
      { name: 'data-page=P-04', marker: 'data-page="P-04"', min: 1, max: 1 },
      { name: 'data-state=archive', marker: 'data-state="archive"', min: 1, max: 1 },
      { name: 'data-field=masking', marker: 'data-field="masking"', min: 1, max: 1 },
    ],
    network: [
      { method: 'GET', path: '/api/v1/cred/merchants/m_2001', status: 200 },
      { method: 'GET', path: '/api/v1/cred/merchants/m_2001/price', status: 200 },
    ],
  },
  {
    seq: '07', page: 'assistant', route: '/pages/assistant/index', tab: false, query: {}, expectedState: 'normal',
    expectedText: ['助手', '帮我找附近的店'],
    dom: [
      { name: 'data-quick-key', marker: 'data-quick-key=', min: 1 },
      { name: 'data-role=welcome', marker: 'data-role="welcome"', min: 1, max: 1 },
    ],
    network: [{ method: 'GET', path: '/api/v1/assist/quick-actions', status: 200 }],
  },
  {
    seq: '08', page: 'merchant-ocr', route: '/pages/merchant/ocr/index', tab: false, query: {}, expectedState: 'normal',
    expectedText: ['证照上传', '证照类型'],
    dom: [
      { name: 'data-region=upload', marker: 'data-region="upload"', min: 1, max: 1 },
      { name: 'data-region=idle', marker: 'data-region="idle"', min: 1, max: 1 },
      { name: 'data-doc-type', marker: 'data-doc-type=', min: 3, max: 3 },
    ],
    network: [], expectNoApi: true,
  },
  {
    seq: '09', page: 'logistics', route: '/pages/logistics/index', tab: false,
    query: { orderId: 'O-190000000000000003' }, expectedState: 'degraded',
    expectedText: ['实时物流', '对象不存在'],
    dom: [{ name: 'data-state=missing-param (应为 0)', marker: 'data-state="missing-param"', max: 0 }],
    network: [
      { method: 'GET', path: '/api/v1/delivery/orders/O-190000000000000003/track', status: 404, code: 3006 },
      { method: 'GET', path: '/api/v1/delivery/orders/O-190000000000000003/rider-location', status: 404, code: 3006 },
    ],
  },
  {
    seq: '10', page: 'item-detail', route: '/pages/item/detail', tab: false, query: { itemId: 'item_9001' }, expectedState: 'normal',
    expectedText: ['商品详情', '演示·有机小米', '规格与库存'],
    dom: [
      { name: 'data-page=P-10', marker: 'data-page="P-10"', min: 1, max: 1 },
      { name: 'data-field=sku-list', marker: 'data-field="sku-list"', min: 1, max: 1 },
      { name: 'data-field=review-list', marker: 'data-field="review-list"', min: 1, max: 1 },
    ],
    network: [
      { method: 'GET', path: '/api/v1/prod/items/item_9001/skus', status: 200 },
      { method: 'GET', path: '/api/v1/prod/items/item_9001', status: 200 },
      { method: 'GET', path: '/api/v1/prod/items/item_9001/reviews', query: { page: '1', pageSize: '20' }, status: 200 },
    ],
  },
  {
    seq: '11', page: 'seckill', route: '/pages/seckill/index', tab: false, query: {}, expectedState: 'normal',
    expectedText: ['秒杀会场', '演示·有机小米'],
    dom: [
      { name: 'data-act-id', marker: 'data-act-id=', min: 1 },
      { name: 'data-field=activity-list', marker: 'data-field="activity-list"', min: 1, max: 1 },
    ],
    network: [
      { method: 'GET', path: '/api/v1/prod/seckill/activities', query: { page: '1', pageSize: '20' }, status: 200 },
      { method: 'GET', path: '/api/v1/prod/seckill/activities/act9001', status: 200 },
    ],
  },
  {
    seq: '12', page: 'order-confirm', route: '/pages/order/confirm', tab: false, query: { itemId: 'item_9001' }, expectedState: 'normal',
    expectedText: ['确认订单', '演示·有机小米'],
    dom: [
      { name: 'data-region=item', marker: 'data-region="item"', min: 1, max: 1 },
      { name: 'data-region=receiver', marker: 'data-region="receiver"', min: 1, max: 1 },
      { name: 'data-region=amount', marker: 'data-region="amount"', min: 1, max: 1 },
      { name: 'data-region=pay', marker: 'data-region="pay"', min: 1, max: 1 },
    ],
    network: [
      { method: 'GET', path: '/api/v1/prod/items/item_9001', status: 200 },
      { method: 'GET', path: '/api/v1/prod/items/item_9001/skus', status: 200 },
    ],
  },
  {
    seq: '13', page: 'order-list', route: '/pages/order/list', tab: false, query: {}, expectedState: 'normal',
    expectedText: ['我的订单', '共 24 条'],
    dom: [
      { name: 'data-order-id', marker: 'data-order-id=', min: 1 },
      { name: 'data-region=summary', marker: 'data-region="summary"', min: 1, max: 1 },
    ],
    network: [{ method: 'GET', path: '/api/v1/trade/orders', query: { page: '1', pageSize: '20' }, status: 200 }],
  },
  {
    seq: '14', page: 'review', route: '/pages/review/index', tab: false, query: { orderId: 'O-190000000000000004' }, expectedState: 'normal',
    expectedText: ['发表评价', '订单 O-190000000000000004'],
    dom: [
      { name: 'data-field=order-summary', marker: 'data-field="order-summary"', min: 1, max: 1 },
      { name: 'data-field=review-form', marker: 'data-field="review-form"', min: 1, max: 1 },
    ],
    network: [{ method: 'GET', path: '/api/v1/trade/orders/O-190000000000000004', status: 200 }],
  },
];

const log = (...parts) => {
  process.stdout.write(`${new Date().toISOString()} ${parts.map(String).join(' ')}\n`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pad2 = (value) => String(value).padStart(2, '0');
const s = (value) => String(value ?? '');

function usage() {
  return [
    '用法: node docs/qa/d2-mp-page-gallery-20261226/capture.mjs [选项]',
    '',
    '选项:',
    '  --out <dir>          输出目录，默认 docs/qa/d2-mp-page-gallery-20261226/mp',
    '  --only <list>        只采集指定页面：序号/home/shop-detail 或 shop/detail，逗号分隔',
    '  --dry-run            只打印计划；不测内存、不探端口、不连 automator、不截图、不写文件',
    `  --mem-floor <GiB>    采集前内存门槛，默认 ${DEFAULT_MEM_FLOOR_GI.toFixed(2)}；不得低于硬停线 ${HARD_MEM_FLOOR_GI.toFixed(2)}`,
    '  --auto-port <port>   automator 端口，默认 9420',
    '  --ws-endpoint <url>  automator 完整地址，默认 ws://127.0.0.1:9420',
    '  --help               显示本帮助',
    '',
    `前置: 先跑 .tmp/memprobe/mem.ps1，FREE_GiB >= --mem-floor（默认 ${DEFAULT_MEM_FLOOR_GI.toFixed(2)}）；每页开始前复测，任一 < ${HARD_MEM_FLOOR_GI.toFixed(2)} 立即停止；8080-8088 与 automator 端口在监听。`,
    '脚本只连接已打开的开发者工具，不启动/关闭工具，不构建，不安装依赖，不写 .tmp。',
  ].join('\n');
}

function parseArgs(argv) {
  const opts = { out: DEFAULT_OUT, only: null, dryRun: false, autoPort: 9420, wsEndpoint: null, help: false, memFloor: DEFAULT_MEM_FLOOR_GI };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--out' || arg === '--only' || arg === '--auto-port' || arg === '--ws-endpoint' || arg === '--mem-floor') {
      if (i + 1 >= argv.length) throw new Error(`参数 ${arg} 缺少值`);
      const value = argv[++i];
      if (arg === '--out') opts.out = path.resolve(value);
      else if (arg === '--only') opts.only = value;
      else if (arg === '--mem-floor') {
        const floor = Number(value);
        if (!Number.isFinite(floor) || floor < HARD_MEM_FLOOR_GI || floor > 64) {
          throw new Error(`无效内存门槛: ${value}（必须 >= ${HARD_MEM_FLOOR_GI.toFixed(2)} GiB 且 <= 64）`);
        }
        opts.memFloor = floor;
      }
      else if (arg === '--auto-port') {
        const port = Number(value);
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`无效端口: ${value}`);
        opts.autoPort = port;
      } else {
        // 仅做格式检查；端口是否存在在 prechecks 中检查。
        const parsed = new URL(value);
        if (parsed.protocol !== 'ws:') throw new Error('--ws-endpoint 只支持 ws:// 地址');
        opts.wsEndpoint = value;
      }
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  if (opts.help) return opts;
  if (opts.wsEndpoint === null) opts.wsEndpoint = `ws://127.0.0.1:${opts.autoPort}`;
  if (opts.only !== null) {
    const rawTokens = opts.only.split(',').map((x) => x.trim().toLowerCase().replace(/^\/+|\/+$/g, '')).filter(Boolean);
    if (rawTokens.length === 0) throw new Error('--only 为空');
    const selected = [];
    const seen = new Set();
    for (const token of rawTokens) {
      const normalized = token.replace(/\//g, '-');
      const plan = PLANS.find((item) => item.seq === pad2(token) || item.page === token || item.page === normalized);
      if (!plan) throw new Error(`--only 中的页面不存在: ${token}`);
      if (!seen.has(plan.seq)) {
        seen.add(plan.seq);
        selected.push(plan);
      }
    }
    opts.plans = selected;
  } else {
    opts.plans = PLANS;
  }
  return opts;
}

function routeWithQuery(plan) {
  const pairs = Object.entries(plan.query || {});
  if (pairs.length === 0) return plan.route;
  return `${plan.route}?${new URLSearchParams(pairs).toString()}`;
}

function printPlan(opts) {
  log(`dry-run: 输出目录 ${opts.out}`);
  log('dry-run: 未执行 mem.ps1、端口探测、automator 连接、wx.request、截图或文件写入');
  for (const plan of opts.plans) {
    log(`[${plan.seq}] ${plan.page} ${routeWithQuery(plan)} 期望=${plan.expectedState} 导航=reLaunch${plan.tab ? '（tabBar 页）' : ''}`);
    log(`  text=${JSON.stringify(plan.expectedText)}`);
    log(`  dom=${plan.dom.map((x) => x.name).join(', ')}`);
    if (plan.expectNoApi) log('  network=无 /api/v1 请求');
    else for (const spec of plan.network) {
      log(`  network=${spec.method} ${spec.path}${spec.status}${spec.code !== undefined ? `/${spec.code}` : ''}`);
    }
  }
}

async function tcpCheck(host, port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (ok, error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ok, error: error || null });
    };
    socket.setTimeout(800, () => finish(false, 'timeout'));
    socket.once('connect', () => finish(true));
    socket.once('error', (err) => finish(false, err && (err.code || err.message)));
  });
}

function getWsEndpointPort(wsEndpoint) {
  const url = new URL(wsEndpoint);
  if (url.protocol !== 'ws:') throw new Error('--ws-endpoint 只支持 ws:// 地址');
  const port = Number(url.port || 80);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('automator 地址端口无效');
  return { host: url.hostname || '127.0.0.1', port };
}

function measureMemory() {
  if (!fs.existsSync(MEM_SCRIPT)) {
    return { ok: false, error: `缺少 ${path.relative(ROOT, MEM_SCRIPT)}` };
  }
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', MEM_SCRIPT],
    { encoding: 'utf8', timeout: 30000 },
  );
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  if (result.error) return { ok: false, error: `mem.ps1 启动失败: ${result.error.message}` };
  if (typeof result.status !== 'number' || result.status !== 0) {
    return { ok: false, error: `mem.ps1 退出码 ${result.status}` };
  }
  const match = /FREE_GiB\s*=\s*([0-9]+(?:\.[0-9]+)?)/.exec(output);
  if (!match) return { ok: false, error: 'mem.ps1 输出中未找到 FREE_GiB' };
  const freeGiB = Number(match[1]);
  return { ok: true, freeGiB, output };
}

function checkMemory(memFloor) {
  log('[precheck] 运行原版 .tmp/memprobe/mem.ps1');
  const memory = measureMemory();
  if (memory.output) process.stdout.write(memory.output.endsWith('\n') ? memory.output : `${memory.output}\n`);
  if (!memory.ok) return memory;
  const freeGiB = memory.freeGiB;
  if (freeGiB < memFloor) {
    log(`[precheck] FREE_GiB=${freeGiB.toFixed(2)} < ${memFloor.toFixed(2)}，跳过采集`);
    return { ok: false, error: `可用内存 ${freeGiB.toFixed(2)} GiB 低于 ${memFloor.toFixed(2)} GiB`, freeGiB };
  }
  log(`[precheck] FREE_GiB=${freeGiB.toFixed(2)} >= ${memFloor.toFixed(2)}`);
  return { ok: true, freeGiB, output };
}

function checkPageMemory(plan) {
  const memory = measureMemory();
  if (!memory.ok) {
    log(`[mem ${plan.seq}] 采样失败: ${memory.error}`);
    return { ok: false, error: memory.error };
  }
  const freeGiB = memory.freeGiB;
  if (freeGiB < HARD_MEM_FLOOR_GI) {
    log(`[mem ${plan.seq}] FREE_GiB=${freeGiB.toFixed(2)} < ${HARD_MEM_FLOOR_GI.toFixed(2)}（硬停线）`);
    return { ok: false, freeGiB, error: `可用内存 ${freeGiB.toFixed(2)} GiB 低于硬停线 ${HARD_MEM_FLOOR_GI.toFixed(2)} GiB` };
  }
  log(`[mem ${plan.seq}] FREE_GiB=${freeGiB.toFixed(2)} >= ${HARD_MEM_FLOOR_GI.toFixed(2)}（硬停线）`);
  return { ok: true, freeGiB };
}

async function runPrechecks(opts) {
  const memory = checkMemory(opts.memFloor);
  if (!memory.ok) return { ok: false, reason: 'memory', detail: memory.error };

  for (const [label, file] of [
    ['构建产物 project.config.json', PROJECT_CONFIG],
    ['miniprogram-automator 目录', AUTOMATOR_DIR],
    ['miniprogram-automator package.json', AUTOMATOR_PKG],
  ]) {
    if (!fs.existsSync(file)) return { ok: false, reason: 'files', detail: `缺少${label}: ${path.relative(ROOT, file)}` };
  }

  const automatorRequire = createRequire(import.meta.url);
  let automatorVersion = null;
  try {
    const pkg = JSON.parse(fs.readFileSync(AUTOMATOR_PKG, 'utf8'));
    automatorVersion = pkg.version || null;
  } catch (err) {
    return { ok: false, reason: 'automator', detail: `读取 automator 版本失败: ${err.message}` };
  }
  log(`[precheck] miniprogram-automator 版本 ${automatorVersion || 'unknown'} @ ${path.relative(ROOT, AUTOMATOR_DIR)}`);

  const ws = getWsEndpointPort(opts.wsEndpoint);
  const portResults = [];
  for (const item of PORTS) {
    const result = await tcpCheck('127.0.0.1', item.port);
    portResults.push({ ...item, ...result });
    log(`[precheck] TCP 127.0.0.1:${item.port} (${item.name}) ${result.ok ? 'listening' : `unreachable: ${result.error}`}`);
  }
  const wsResult = await tcpCheck(ws.host, ws.port);
  portResults.push({ name: 'miniprogram-automator', port: ws.port, ...wsResult });
  log(`[precheck] TCP ${ws.host}:${ws.port} (miniprogram-automator) ${wsResult.ok ? 'listening' : `unreachable: ${wsResult.error}`}`);
  const down = portResults.filter((x) => !x.ok);
  if (down.length > 0) {
    return {
      ok: false,
      reason: 'ports',
      detail: `端口未监听: ${down.map((x) => `${x.name}:${x.port}`).join(', ')}`,
      portResults,
    };
  }

  return { ok: true, automatorRequire, automatorVersion, portResults, wsEndpoint: opts.wsEndpoint };
}

function textFromXml(xml) {
  if (!xml) return '';
  const withoutComments = s(xml)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<wxs[\s\S]*?<\/wxs>/g, ' ');
  const raw = withoutComments
    .replace(/<[^>]*>/g, '\n')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
  const lines = raw
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return lines.join('\n');
}

function countLiteral(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let index = 0;
  while (true) {
    const found = haystack.indexOf(needle, index);
    if (found === -1) return count;
    count += 1;
    index = found + needle.length;
  }
}

function evaluateText(plan, text) {
  const compact = text.replace(/\s+/g, ' ');
  const missing = plan.expectedText.filter((item) => !compact.includes(item.replace(/\s+/g, ' ')));
  return { pass: missing.length === 0, missing, expectedCount: plan.expectedText.length };
}

function evaluateDom(plan, xml) {
  const checks = plan.dom.map((item) => {
    const actual = countLiteral(xml, item.marker);
    const minOk = item.min === undefined || actual >= item.min;
    const maxOk = item.max === undefined || actual <= item.max;
    return {
      name: item.name,
      marker: item.marker,
      actual,
      ...(item.min !== undefined ? { min: item.min } : {}),
      ...(item.max !== undefined ? { max: item.max } : {}),
      pass: minOk && maxOk,
    };
  });
  return { pass: checks.every((item) => item.pass), checks };
}

function normalizeRoute(route) {
  return `/${s(route).replace(/^\/+/, '')}`;
}

function queryMatches(expected, actual) {
  const missing = [];
  const mismatched = [];
  for (const [key, value] of Object.entries(expected || {})) {
    if (!Object.prototype.hasOwnProperty.call(actual || {}, key)) missing.push(key);
    else if (s(actual[key]) !== s(value)) mismatched.push({ key, expected: value, actual: actual[key] });
  }
  return { pass: missing.length === 0 && mismatched.length === 0, missing, mismatched };
}

function evaluateRoute(plan, snapshot) {
  const actualRoute = snapshot.route;
  const actualQuery = snapshot.options || {};
  const query = queryMatches(plan.query, actualQuery);
  const pass = actualRoute === plan.route && query.pass;
  return {
    pass,
    expectedRoute: plan.route,
    actualRoute,
    expectedQuery: plan.query || {},
    actualQuery,
    query,
    missingQueryKeys: query.missing,
    queryMismatches: query.mismatched,
  };
}

function splitApiUrl(raw) {
  const value = s(raw);
  try {
    const url = new URL(value, 'http://wx.local');
    return { pathname: url.pathname, searchParams: url.searchParams, url: `${url.pathname}${url.search}` };
  } catch (err) {
    return { pathname: value.split('?')[0], searchParams: new URLSearchParams(value.split('?')[1] || ''), url: value };
  }
}

function normalizeApiRecord(raw) {
  const parts = splitApiUrl(raw.url);
  const record = {
    method: s(raw.method || 'GET').toUpperCase(),
    url: parts.url,
    status: typeof raw.status === 'number' ? raw.status : null,
  };
  if (raw.code !== undefined && raw.code !== null) record.code = raw.code;
  if (typeof raw.ms === 'number') record.ms = raw.ms;
  if (raw.fail) record.fail = raw.fail;
  return record;
}

function networkSpecMatches(record, spec) {
  if (record.method !== spec.method.toUpperCase()) return false;
  const parts = splitApiUrl(record.url);
  if (parts.pathname !== spec.path) return false;
  if (record.status !== spec.status) return false;
  if (spec.code !== undefined && Number(record.code) !== Number(spec.code)) return false;
  for (const [key, value] of Object.entries(spec.query || {})) {
    if (parts.searchParams.get(key) !== s(value)) return false;
  }
  return true;
}

function evaluateNetwork(plan, records) {
  if (plan.expectNoApi) {
    return { pass: records.length === 0, expectedCount: 0, actualCount: records.length, checks: [] };
  }
  const checks = plan.network.map((spec) => {
    const candidates = records
      .filter((record) => record.method === spec.method.toUpperCase() && splitApiUrl(record.url).pathname === spec.path)
      .map((record) => record);
    const matched = records.find((record) => networkSpecMatches(record, spec)) || null;
    return {
      method: spec.method,
      path: spec.path,
      query: spec.query || {},
      expectedStatus: spec.status,
      ...(spec.code !== undefined ? { expectedCode: spec.code } : {}),
      pass: Boolean(matched),
      matched,
      candidates,
    };
  });
  return { pass: checks.every((item) => item.pass), actualCount: records.length, checks };
}

async function readSnapshot(mp) {
  const info = await mp.evaluate(() => {
    const pages = getCurrentPages();
    const page = pages[pages.length - 1];
    return {
      route: page && page.route,
      options: page && JSON.parse(JSON.stringify(page.options || {})),
      stack: pages.map((item) => item.route),
    };
  });
  const snapshot = {
    route: normalizeRoute(info && info.route),
    options: (info && info.options) || {},
    stack: (info && info.stack) || [],
    xml: '',
    text: '',
  };
  try {
    const page = await mp.currentPage();
    const root = await page.$('*');
    if (root) {
      snapshot.xml = await root.outerWxml();
      snapshot.text = textFromXml(snapshot.xml);
    }
  } catch (err) {
    snapshot.textError = err && err.message ? err.message : String(err);
  }
  return snapshot;
}

async function readApiLog(mp) {
  const raw = await mp.evaluate(() => JSON.parse(JSON.stringify(globalThis.__d2MpLog || [])));
  return (Array.isArray(raw) ? raw : [])
    .map(normalizeApiRecord)
    .filter((record) => record.url.includes('/api/v1'));
}

function evaluateNonScreenshot(plan, snapshot, records) {
  return {
    route: evaluateRoute(plan, snapshot),
    expectedText: evaluateText(plan, snapshot.text || ''),
    dom: evaluateDom(plan, snapshot.xml || ''),
    network: evaluateNetwork(plan, records),
  };
}

function allNonScreenshotPass(assertions) {
  return assertions.route.pass && assertions.expectedText.pass && assertions.dom.pass && assertions.network.pass;
}

function failedAssertionNames(assertions) {
  const names = [];
  if (!assertions.route.pass) names.push('route');
  if (!assertions.expectedText.pass) names.push('expectedText');
  if (!assertions.dom.pass) names.push('dom');
  if (!assertions.network.pass) names.push('network');
  return names;
}

async function takeScreenshot(mp, tempPath) {
  try {
    await mp.screenshot({ path: tempPath });
    if (!fs.existsSync(tempPath)) {
      return { ok: false, error: 'screenshot() 返回但未生成文件' };
    }
    const buffer = fs.readFileSync(tempPath);
    if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIG)) {
      return { ok: false, error: '截图文件不是合法 PNG', bytes: buffer.length };
    }
    return {
      ok: true,
      tempPath,
      bytes: buffer.length,
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function artifactBase(plan, state) {
  return `D2-mp-${plan.seq}-${plan.page}-${state}`;
}

function removePageArtifacts(outDir, plan) {
  const prefix = `D2-mp-${plan.seq}-${plan.page}-`;
  for (const name of fs.readdirSync(outDir)) {
    if (!name.startsWith(prefix) || !(name.endsWith('.png') || name.endsWith('.json'))) continue;
    const target = path.join(outDir, name);
    try {
      if (fs.statSync(target).isFile()) fs.rmSync(target);
    } catch (err) {
      log(`[cleanup] 跳过 ${name}: ${err.message}`);
    }
  }
}

async function capturePage({ mp, plan, outDir, tmpDir, wsEndpoint, automatorVersion }) {
  log(`[capture ${plan.seq}] ${plan.page} -> ${routeWithQuery(plan)} (reLaunch${plan.tab ? ', tabBar 页' : ''})`);
  removePageArtifacts(outDir, plan);

  await mp.evaluate(() => {
    globalThis.__d2MpLog = [];
    return true;
  });

  const start = Date.now();
  let snapshot = null;
  let records = [];
  let assertions = null;
  let waited = false;
  let navigationError = null;
  try {
    await mp.reLaunch(routeWithQuery(plan));
    const deadline = Date.now() + WAIT_MS;
    do {
      snapshot = await readSnapshot(mp);
      records = await readApiLog(mp);
      assertions = evaluateNonScreenshot(plan, snapshot, records);
      if (allNonScreenshotPass(assertions)) {
        waited = true;
        break;
      }
      await sleep(POLL_MS);
    } while (Date.now() < deadline);
  } catch (err) {
    // 导航/读取本身失败：仍尝试保留一张现场图；若截图不可得，仅写 failed JSON。
    navigationError = err && err.message ? err.message : String(err);
    log(`[capture ${plan.seq}] 导航/读取异常: ${navigationError}`);
  }
  const elapsedMs = Date.now() - start;

  // 无论等待是否满足，都取一次最终快照（前面 catch 时 snapshot 可能为 null）。
  try {
    if (!snapshot) snapshot = await readSnapshot(mp);
    records = await readApiLog(mp);
    assertions = evaluateNonScreenshot(plan, snapshot, records);
  } catch (err) {
    if (!snapshot) snapshot = { route: null, options: {}, stack: [], xml: '', text: '' };
    if (!assertions) assertions = evaluateNonScreenshot(plan, snapshot, records);
    log(`[capture ${plan.seq}] 最终快照读取失败: ${err && err.message ? err.message : err}`);
  }
  if (!assertions) assertions = evaluateNonScreenshot(plan, snapshot, records);

  // 超时时可能恰好凑齐，再判定一次。
  if (!waited && allNonScreenshotPass(assertions)) waited = true;

  const tempPng = path.join(tmpDir, `${plan.seq}-${plan.page}.png`);
  let shot = await takeScreenshot(mp, tempPng);
  if (!shot.ok) log(`[capture ${plan.seq}] 截图失败: ${shot.error || 'unknown'}`);

  let screenshotPass = Boolean(shot.ok && shot.width === VIEWPORT.width && shot.height === VIEWPORT.height);
  let screenshotReason = null;
  if (!shot.ok) screenshotReason = shot.error || '截图失败';
  else if (!screenshotPass) screenshotReason = `截图 IHDR 为 ${shot.width}x${shot.height}，不是 375x812`;

  const routePass = assertions.route.pass;
  let state;
  if (navigationError) state = 'failed';
  else if (!routePass) state = 'failed';
  else if (!shot.ok || !screenshotPass) state = 'failed';
  else if (plan.expectedState === 'degraded') state = 'degraded';
  else if (allNonScreenshotPass(assertions)) state = 'normal';
  else state = 'degraded';

  const base = artifactBase(plan, state);
  let screenshotName = null;
  if (shot.ok) {
    const finalPng = path.join(outDir, `${base}.png`);
    fs.copyFileSync(shot.tempPath, finalPng);
    screenshotName = `${base}.png`;
  }

  const notes = [];
  notes.push(`导航方式 reLaunch，目标 ${routeWithQuery(plan)}${plan.tab ? '（tabBar 页）' : ''}；关闭旧页面并重新触发目标页加载。`);
  if (navigationError) notes.push(`导航或等待期间异常：${navigationError}。`);
  if (elapsedMs >= WAIT_MS) notes.push(`等待断言就绪超过 ${WAIT_MS}ms，按超时后的实际状态记录。`);
  if (waited) notes.push('文本/DOM/网络断言在等待窗口内全部成立。');
  else notes.push(`等待窗口 ${WAIT_MS}ms 内未全部成立，按超时后的实际断言记录。`);
  if (plan.expectedState === 'degraded') notes.push('期望态为 degraded（D1 实测到物流对象不存在导致的错误态）。');
  if (state === 'degraded') {
    if (plan.expectedState === 'normal') notes.push(`期望态 normal，未成立断言：${failedAssertionNames(assertions).join(', ') || '无'}。`);
    if (!assertions.expectedText.pass) notes.push(`缺少期望文本：${assertions.expectedText.missing.join('、') || '（空）'}。`);
    if (!assertions.dom.pass) notes.push(`DOM 未满足：${assertions.dom.checks.filter((x) => !x.pass).map((x) => x.name).join('、')}。`);
    if (!assertions.network.pass) {
      notes.push(`网络未满足：${assertions.network.checks.filter((x) => !x.pass).map((x) => `${x.method} ${x.path} -> ${x.expectedStatus}${x.expectedCode !== undefined ? `/${x.expectedCode}` : ''}`).join('；')}。`);
    }
  }
  if (!routePass) {
    notes.push(`实际路由 ${snapshot.route || '(未知)'}，与目标 ${plan.route} 不符${assertions.route.missingQueryKeys.length ? `；缺 query: ${assertions.route.missingQueryKeys.join(',')}` : ''}${assertions.route.queryMismatches.length ? `；query 不符: ${JSON.stringify(assertions.route.queryMismatches)}` : ''}。`);
  }
  if (!shot.ok) {
    notes.push(`截图未取得：${shot.error || 'unknown'}。`);
  } else if (!screenshotPass) {
    notes.push(`${screenshotReason}；原图保留为失败证据，未缩放/裁剪/伪造。`);
  }

  assertions.screenshot = {
    pass: screenshotPass,
    expectedWidth: VIEWPORT.width,
    expectedHeight: VIEWPORT.height,
    width: shot.ok ? shot.width : null,
    height: shot.ok ? shot.height : null,
    bytes: shot.ok ? shot.bytes : null,
    sha256: shot.ok ? shot.sha256 : null,
    error: shot.ok ? null : (shot.error || '截图失败'),
    ...(screenshotReason && shot.ok ? { reason: screenshotReason } : {}),
  };

  const capturedAt = new Date().toISOString();
  const record = {
    seq: plan.seq,
    page: plan.page,
    route: plan.route,
    routeWithQuery: routeWithQuery(plan),
    query: plan.query,
    actualRoute: snapshot.route,
    actualQuery: snapshot.options || {},
    state,
    expectedState: plan.expectedState,
    capturedAt,
    viewport: {
      ...VIEWPORT,
      screenshotWidth: shot.ok ? shot.width : null,
      screenshotHeight: shot.ok ? shot.height : null,
      matchesScreenshot: screenshotPass,
    },
    apiRequests: records,
    textDigest: s(snapshot.text).slice(0, 800),
    textLength: s(snapshot.text).length,
    expectedText: plan.expectedText,
    assertions,
    screenshot: screenshotName,
    notes,
    captureTool: {
      script: 'docs/qa/d2-mp-page-gallery-20261226/capture.mjs',
      automator: 'miniprogram-automator',
      automatorVersion: automatorVersion || null,
      automatorPath: '.tmp/mp-audit/node_modules/miniprogram-automator',
      wsEndpoint,
      screenshotApi: 'screenshot() → App.captureScreenshot',
      networkHook: 'wx.request patch，记录所有 /api/v1 请求',
    },
  };
  const jsonName = `${base}.json`;
  fs.writeFileSync(path.join(outDir, jsonName), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  log(`[capture ${plan.seq}] state=${state} png=${screenshotName || '(无)'} json=${jsonName} elapsed=${elapsedMs}ms`);
  return { seq: plan.seq, page: plan.page, state, jsonName, pngName: screenshotName };
}

function writeFailedRecord({ plan, outDir, opts, automatorVersion, error }) {
  try {
    removePageArtifacts(outDir, plan);
  } catch (err) {
    log(`[failed ${plan.seq}] 清理旧产物失败: ${err.message}`);
  }
  const capturedAt = new Date().toISOString();
  const base = artifactBase(plan, 'failed');
  const record = {
    seq: plan.seq,
    page: plan.page,
    route: plan.route,
    routeWithQuery: routeWithQuery(plan),
    query: plan.query,
    actualRoute: null,
    actualQuery: {},
    state: 'failed',
    expectedState: plan.expectedState,
    capturedAt,
    viewport: {
      ...VIEWPORT,
      screenshotWidth: null,
      screenshotHeight: null,
      matchesScreenshot: false,
    },
    apiRequests: [],
    textDigest: '',
    textLength: 0,
    expectedText: plan.expectedText,
    assertions: {
      route: { pass: false, expectedRoute: plan.route, actualRoute: null, expectedQuery: plan.query, actualQuery: {}, query: { pass: false, missing: Object.keys(plan.query), mismatched: [] }, missingQueryKeys: Object.keys(plan.query), queryMismatches: [] },
      expectedText: { pass: false, missing: plan.expectedText, expectedCount: plan.expectedText.length },
      dom: { pass: false, checks: [] },
      network: { pass: false, checks: [] },
      screenshot: { pass: false, expectedWidth: VIEWPORT.width, expectedHeight: VIEWPORT.height, width: null, height: null, bytes: null, sha256: null, error: '未执行到截图' },
    },
    screenshot: null,
    notes: [`页面采集过程抛出异常，未取得可用截图：${error && error.message ? error.message : String(error)}`],
    captureTool: {
      script: 'docs/qa/d2-mp-page-gallery-20261226/capture.mjs',
      automator: 'miniprogram-automator',
      automatorVersion: automatorVersion || null,
      automatorPath: '.tmp/mp-audit/node_modules/miniprogram-automator',
      wsEndpoint: opts.wsEndpoint,
      screenshotApi: 'screenshot() → App.captureScreenshot',
      networkHook: 'wx.request patch，记录所有 /api/v1 请求',
    },
  };
  const jsonName = `${base}.json`;
  try {
    fs.writeFileSync(path.join(outDir, jsonName), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    log(`[failed ${plan.seq}] state=failed json=${jsonName} error=${error && error.message ? error.message : String(error)}`);
  } catch (err) {
    log(`[failed ${plan.seq}] 写 JSON 也失败: ${err.message}`);
  }
  return { seq: plan.seq, page: plan.page, state: 'failed', jsonName, pngName: null };
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`参数错误: ${err.message}\n\n${usage()}\n`);
    return 64;
  }
  if (opts.help) {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }
  if (opts.dryRun) {
    printPlan(opts);
    return 0;
  }

  log(`D2 MP 图册采集：${opts.plans.length} 页，输出 ${opts.out}`);
  log('注意：脚本只连接已打开的开发者工具；不自动登录、不点击提交、不展开订单、不构建。');
  const prechecks = await runPrechecks(opts);
  if (!prechecks.ok) {
    process.stderr.write(`前置检查失败（${prechecks.reason}）: ${prechecks.detail}\n`);
    return 2;
  }
  if (prechecks.automatorVersion && prechecks.automatorVersion !== '0.13.0') {
    log(`[precheck] 提示：实测 automator 版本为 ${prechecks.automatorVersion}，本方案记录的是 0.13.0。`);
  }

  const automator = prechecks.automatorRequire(AUTOMATOR_DIR);
  let mp = null;
  let exitCode = 0;
  let tmpDir = null;
  const results = [];
  let memoryStopped = false;
  try {
    fs.mkdirSync(opts.out, { recursive: true });
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'd2-mp-gallery-'));
    log(`[capture] 连接 automator: ${opts.wsEndpoint}`);
    mp = await automator.connect({ wsEndpoint: opts.wsEndpoint });

    const patchResult = await mp.evaluate(() => {
      if (globalThis.__d2MpPatched !== 'd2-mp-1') {
        const originalRequest = wx.request;
        wx.request = function patchedRequest(requestOptions) {
          const options = requestOptions || {};
          const record = {
            url: options.url,
            method: options.method || 'GET',
            beginMs: Date.now(),
          };
          const shouldRecord = String(options.url || '').includes('/api/v1');
          if (shouldRecord) {
            globalThis.__d2MpLog = globalThis.__d2MpLog || [];
            globalThis.__d2MpLog.push(record);
          }
          return originalRequest.call(wx, Object.assign({}, options, {
            success(response) {
              record.status = response && response.statusCode;
              record.ms = Date.now() - record.beginMs;
              const data = response && response.data;
              let code;
              if (data && typeof data === 'object') {
                if (data.code !== undefined && data.code !== null) code = data.code;
                else if (data.error && typeof data.error === 'object' && data.error.code !== undefined) code = data.error.code;
              }
              if (code !== undefined && code !== null) {
                const numeric = Number(code);
                record.code = Number.isFinite(numeric) ? numeric : code;
              }
              if (options.success) options.success(response);
            },
            fail(error) {
              record.ms = Date.now() - record.beginMs;
              record.fail = (error && error.errMsg) || 'request:fail';
              if (options.fail) options.fail(error);
            },
          }));
        };
        globalThis.__d2MpPatched = 'd2-mp-1';
      }
      globalThis.__d2MpLog = [];
      return true;
    });
    if (!patchResult) throw new Error('安装 wx.request 记录补丁失败');
    log('[capture] 已安装 wx.request 记录补丁（仅 /api/v1）');

    for (const plan of opts.plans) {
      const pageMemory = checkPageMemory(plan);
      if (!pageMemory.ok) {
        memoryStopped = true;
        log(`[capture] 内存硬停线触发（${pageMemory.error}），立即停止采集；不重试、不调低。`);
        break;
      }
      try {
        const result = await capturePage({
          mp,
          plan,
          outDir: opts.out,
          tmpDir,
          wsEndpoint: opts.wsEndpoint,
          automatorVersion: prechecks.automatorVersion,
        });
        results.push(result);
      } catch (err) {
        results.push(writeFailedRecord({
          plan,
          outDir: opts.out,
          opts,
          automatorVersion: prechecks.automatorVersion,
          error: err,
        }));
      }
    }
  } catch (err) {
    log(`[capture] 采集通道失败: ${err && err.stack ? err.stack : err}`);
    return 2;
  } finally {
    if (mp) {
      try {
        await mp.disconnect();
        log('[capture] 已断开 automator（未关闭开发者工具）');
      } catch (err) {
        log(`[capture] 断开 automator 失败: ${err.message}`);
      }
    }
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch (err) {
        log(`[capture] 清理系统临时目录失败: ${err.message}`);
      }
    }
  }

  const counts = { normal: 0, degraded: 0, failed: 0 };
  for (const result of results) counts[result.state] = (counts[result.state] || 0) + 1;
  log(`[summary] normal=${counts.normal} degraded=${counts.degraded} failed=${counts.failed} total=${results.length}`);
  for (const result of results) {
    log(`[summary] ${result.seq} ${result.page} state=${result.state} png=${result.pngName || '(无)'} json=${result.jsonName}`);
  }
  if (memoryStopped) {
    log(`[summary] 内存硬停线触发，提前停止；已执行 ${results.length}/${opts.plans.length} 页，剩余 ${opts.plans.length - results.length} 页未采集。`);
    exitCode = 3;
  } else {
    exitCode = counts.failed > 0 ? 1 : 0;
  }
  return exitCode;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    process.stderr.write(`capture.mjs 未捕获异常: ${err && err.stack ? err.stack : err}\n`);
    process.exitCode = 1;
  });
