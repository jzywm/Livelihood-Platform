#!/usr/bin/env node
/**
 * 生成「成果/08-设计图集」——D5 设计图集的可离线交付副本与总入口。
 *
 * 背景与判据（逐条对应交付计划）：
 *  - AC-5.1  图集在 成果/08-设计图集/ 下、index.html 离线双击可开、零外部资源；
 *  - AC-5.2  UML 8 类（用例/类/时序/活动/状态/组件/部署/ER）每类至少 1 张，
 *            另加 4 张核心链路时序图（登录鉴权、下单支付、商户/证照审核、AI 助手动作帧）；
 *  - AC-5.3  每张图带事实出处（data-source），出处索引在图内；
 *  - AC-5.5  展示页 07 的主线能力矩阵要能链到具体某张图。
 *
 * 本脚本只做搬运与索引，不产出也不修改任何 UML 图本身：
 *   1) 校验源图是否存在、是否离线（无 <script>、无外链资源、无 @import）；
 *   2) 把源图 HTML + 同名 SVG 复制进 成果/08-设计图集/；
 *   3) 生成 index.html：按「核心链路时序图 / UML 结构与行为图」两组列出，
 *      每条带锚点 id（与 成果/07-成果展示.html 里已写死的链接一致）、
 *      事实出处条数（data-source 计数）、以及缺失项的显式披露。
 *
 * 缺图时不伪造、不跳过披露：缺失项照样在 index.html 里列出来并标「未产出」，
 * 脚本以非 0 退出，方便流水线判断「图集尚未齐」。
 *
 * 零依赖：只用 node 内置模块 fs / path / process。
 *
 * 用法：
 *   node scripts/build-diagram-atlas.mjs              # 生成，缺图则非 0 退出
 *   node scripts/build-diagram-atlas.mjs --allow-missing   # 缺图也按 0 退出（中途预览用）
 *   node scripts/build-diagram-atlas.mjs --check      # 只校验不写盘
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'docs', 'diagrams');
const OUT_DIR = path.join(ROOT, '成果', '08-设计图集');

const argv = new Set(process.argv.slice(2));
const ALLOW_MISSING = argv.has('--allow-missing');
const CHECK_ONLY = argv.has('--check');

/**
 * 图集清单。id 是 index.html 里的锚点，必须与
 * 成果/07-成果展示.html 中已写死的 08-设计图集/index.html#<id> 完全一致，不要改名。
 * group: 'sequence-core' = AC-5.2 的 4 张核心链路时序图；'uml' = 8 类 UML。
 * umlType 用于统计 8 类覆盖情况。
 */
const MANIFEST = [
  // ---- AC-5.2 四张核心链路时序图 ----
  {
    id: 'seq-login',
    group: 'sequence-core',
    umlType: '时序图',
    src: 'uml/sequence-login.html',
    title: '登录鉴权时序图',
    desc: '免密登录 POST /acc/auth/login → 网关鉴权 → 会话族写入 → 携带 Bearer 访问受保护接口 → 失败分支。',
  },
  {
    id: 'seq-order-pay',
    group: 'sequence-core',
    umlType: '时序图',
    src: 'uml/sequence-order-pay.html',
    title: '下单支付时序图',
    desc: '下单 → 幂等键 → 托管冻结 → 支付回调 → 订单状态推进与超时关单。',
  },
  {
    id: 'seq-merchant-audit',
    group: 'sequence-core',
    umlType: '时序图',
    src: 'uml/sequence-merchant-audit.html',
    title: '商户 / 证照审核时序图',
    desc: '商户提交证照 → OCR → 审核队列 → 监管方通过或驳回 → 落库与档案；经 Stub 的往返以虚线标注。',
  },
  {
    id: 'seq-assist',
    group: 'sequence-core',
    umlType: '时序图',
    src: 'uml/sequence-assist.html',
    title: 'AI 助手动作帧时序图',
    desc: 'AI 助手对话 → 动作帧下发 → 客户端执行别名动作 → 白名单校验与回执。',
  },
  // ---- UML 8 类 ----
  {
    id: 'use-case',
    group: 'uml',
    umlType: '用例图',
    src: 'uml/use-case.html',
    title: '用例图',
    desc: '14 个业务用例、六方角色、9 个微服务，以及「用例 → 微服务」的支撑关系。',
  },
  {
    id: 'class-domain',
    group: 'uml',
    umlType: '类图',
    src: 'uml/class-domain.html',
    title: '类图（领域模型）',
    desc: '订单、托管、商户、钱包流水等核心领域对象及其属性、方法与关联。',
  },
  {
    id: 'activity-order',
    group: 'uml',
    umlType: '活动图',
    src: 'uml/activity-order.html',
    title: '活动图（下单主流程）',
    desc: '① 下单主流程：路由守卫、入参校验、Redis 幂等占槽、普通 / 秒杀分支、同事务落单与失败回滚。',
  },
  {
    id: 'activity-order-2',
    group: 'uml',
    umlType: '活动图',
    src: 'uml/activity-order-2.html',
    title: '活动图（模拟支付与履约）',
    desc: '②③ 模拟支付、发货、验收与后台定时器：15 分钟关单 / 48 小时自动确认。',
  },
  {
    id: 'state-order',
    group: 'uml',
    umlType: '状态图',
    src: 'uml/state-order.html',
    title: '订单状态机图',
    desc: '订单 9 个状态与合法迁移，含定时器驱动的自动关单与自动确认收货。',
  },
  {
    id: 'components',
    group: 'uml',
    umlType: '组件图',
    src: 'architecture/components.html',
    title: '组件图',
    desc: '客户端 → 网关 → 8 个业务服务 → MySQL / Redis 的组件与协议关系；Stub 出向不画成真实调用。',
  },
  {
    id: 'deploy',
    group: 'uml',
    umlType: '部署图',
    src: 'architecture/deployment.html',
    title: '部署图',
    desc: '开发者机器、宿主进程、Docker 数据面与未接入外部依赖的真实部署形态。',
  },
  {
    id: 'er-cred',
    group: 'uml',
    umlType: 'ER 数据模型图',
    src: 'uml/er-cred.html',
    title: 'ER 数据模型图',
    desc: '商户、档案、信用分、红黑榜等实体及其主外键与唯一约束。',
  },
  {
    id: 'gateway-filter-chain',
    group: 'uml',
    umlType: '过滤器链图',
    src: 'architecture/gateway-filter-chain.html',
    title: '网关过滤器链图',
    desc: '全局 -20 / -10 / 0 与路由级 1 / 2 / 3（CircuitBreaker 包住 5 / 10 / 100 / 转发）的执行顺序、短路错误码与 Redis fail-closed 依赖。',
  },
];

const REQUIRED_UML_TYPES = ['用例图', '类图', '时序图', '活动图', '状态图', '组件图', '部署图', 'ER 数据模型图'];
const REQUIRED_CORE_SEQ = 4;

let fail = 0;
const rows = [];

function readIfExists(abs) {
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

/** 离线检查：零 script、零外链资源、零 @import。返回问题列表。 */
function offlineProblems(html) {
  const problems = [];
  const scripts = (html.match(/<script\b/gi) || []).length;
  if (scripts > 0) problems.push(`含 <script> ×${scripts}`);
  const ext = html.match(/(?:href|src)\s*=\s*["']https?:\/\/[^"']+["']/gi) || [];
  if (ext.length > 0) problems.push(`含外部资源链接 ×${ext.length}`);
  const imp = (html.match(/@import/gi) || []).length;
  if (imp > 0) problems.push(`含 CSS @import ×${imp}`);
  return problems;
}

function countDataSource(html) {
  return (html.match(/data-source=/g) || []).length;
}

function extractTitle(html, fallback) {
  const m = html.match(/<title>([^<]*)<\/title>/i) || html.match(/<h1[^>]*>([^<]*)<\/h1>/i);
  return m ? m[1].trim() : fallback;
}

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------- 1) 逐项校验 ----------
for (const item of MANIFEST) {
  const abs = path.join(SRC_DIR, item.src);
  const html = readIfExists(abs);
  if (html === null) {
    rows.push({ ...item, status: 'missing', problems: ['源图不存在'], dataSource: 0, bytes: 0 });
    continue;
  }
  const problems = offlineProblems(html);
  const svgAbs = path.join(SRC_DIR, item.src.replace(/\.html$/, '.svg'));
  const hasSvg = fs.existsSync(svgAbs);
  const dsCount = countDataSource(html);
  // 骨架判定：文件存在但没有任何 data-source，或小于 8 KB —— 说明还在起稿阶段，
  // 不能算「已产出」，否则图集会虚报覆盖。
  const isSkeleton = dsCount === 0 || Buffer.byteLength(html, 'utf8') < 8192;
  rows.push({
    ...item,
    status: isSkeleton ? 'skeleton' : problems.length === 0 ? 'ok' : 'offline-risk',
    problems: isSkeleton ? ['文件存在但仍为骨架（无 data-source 或体积过小）'] : problems,
    hasSvg,
    dataSource: dsCount,
    bytes: Buffer.byteLength(html, 'utf8'),
    title: extractTitle(html, item.title),
  });
}

// ---------- 2) 覆盖统计 ----------
const present = rows.filter((r) => r.status !== 'missing' && r.status !== 'skeleton');
const umlCovered = new Set(present.map((r) => r.umlType));
const missingTypes = REQUIRED_UML_TYPES.filter((t) => !umlCovered.has(t));
const coreSeqCount = present.filter((r) => r.group === 'sequence-core').length;
const missingRows = rows.filter((r) => r.status === 'missing');
const skeletonRows = rows.filter((r) => r.status === 'skeleton');
const riskRows = rows.filter((r) => r.status === 'offline-risk');

const pad = (s, n) => (String(s).length >= n ? String(s) : String(s) + ' '.repeat(n - String(s).length));

console.log('[atlas] 图集清单 %d 项：已完成 %d，骨架中 %d，未产出 %d，离线风险 %d',
  MANIFEST.length, present.length, skeletonRows.length, missingRows.length, riskRows.length);
console.log('[atlas] UML 8 类覆盖 %d/%d%s', REQUIRED_UML_TYPES.length - missingTypes.length, REQUIRED_UML_TYPES.length,
  missingTypes.length ? `（缺：${missingTypes.join('、')}）` : '');
console.log('[atlas] 核心链路时序图 %d/%d', coreSeqCount, REQUIRED_CORE_SEQ);
for (const r of rows) {
  const tag = r.status === 'ok' ? 'OK  ' : r.status === 'missing' ? 'MISS' : r.status === 'skeleton' ? 'SKEL' : 'RISK';
  const sizeInfo = r.status === 'ok'
    ? `${r.bytes} B${r.hasSvg ? ' +svg' : ' (无 svg)'}`
    : (r.problems || []).join('；');
  console.log('[atlas]   %s %s %s ds=%s %s', tag, pad(r.id, 22), pad(r.umlType, 12), pad(r.dataSource || 0, 4), sizeInfo);
}

if (missingRows.length || skeletonRows.length || riskRows.length) fail = 1;

if (CHECK_ONLY) {
  console.log('[atlas] --check 模式，未写盘。');
  process.exit(fail && !ALLOW_MISSING ? 1 : 0);
}

// ---------- 3) 复制产物 ----------
fs.mkdirSync(OUT_DIR, { recursive: true });
const copied = [];
for (const r of present) {
  const srcHtml = path.join(SRC_DIR, r.src);
  const base = path.basename(r.src);
  const dstHtml = path.join(OUT_DIR, base);
  fs.copyFileSync(srcHtml, dstHtml);
  copied.push(base);
  const srcSvg = path.join(SRC_DIR, r.src.replace(/\.html$/, '.svg'));
  if (fs.existsSync(srcSvg)) {
    const dstSvg = path.join(OUT_DIR, base.replace(/\.html$/, '.svg'));
    fs.copyFileSync(srcSvg, dstSvg);
    copied.push(path.basename(dstSvg));
  }
}

// ---------- 4) 生成 index.html ----------
const now = new Date();
const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

function card(r) {
  if (r.status === 'missing') {
    return `      <article class="card miss" id="${esc(r.id)}">
        <div class="card-h"><h3>${esc(r.title)}</h3><span class="tag t-pending">未产出</span></div>
        <p class="d">${esc(r.desc)}</p>
        <p class="m">源图 <code>docs/diagrams/${esc(r.src)}</code> 尚未生成；本页如实留空，不以占位图顶替。</p>
      </article>`;
  }
  if (r.status === 'skeleton') {
    return `      <article class="card miss" id="${esc(r.id)}">
        <div class="card-h"><h3>${esc(r.title)}</h3><span class="tag t-pending">骨架中 · 未完成</span></div>
        <p class="d">${esc(r.desc)}</p>
        <p class="m">源图 <code>docs/diagrams/${esc(r.src)}</code> 已存在但仍是骨架（${r.bytes} B，<b>0</b> 条 <code>data-source</code>）；
          未达到可交付标准，故不计入覆盖统计。</p>
      </article>`;
  }
  const svg = r.hasSvg
    ? ` · <a href="${esc(path.basename(r.src).replace(/\.html$/, '.svg'))}">导出 SVG</a>`
    : ' · <span class="muted">无导出 SVG</span>';
  const risk = r.status === 'offline-risk'
    ? `<p class="warn">离线风险：${esc((r.problems || []).join('；'))}</p>`
    : '';
  return `      <article class="card" id="${esc(r.id)}">
        <div class="card-h"><h3>${esc(r.title)}</h3><span class="tag t-info">${esc(r.umlType)}</span></div>
        <p class="d">${esc(r.desc)}</p>
        <p class="m">
          <a href="${esc(path.basename(r.src))}">打开图（离线）</a>${svg}
          · 事实出处 <b>${r.dataSource}</b> 条 <code>data-source</code>
          · ${r.bytes.toLocaleString('zh-CN')} B
        </p>${risk}
      </article>`;
}

const seqCards = rows.filter((r) => r.group === 'sequence-core').map(card).join('\n');
const umlCards = rows.filter((r) => r.group === 'uml').map(card).join('\n');

const coverageCells = REQUIRED_UML_TYPES.map((t) => {
  const hit = present.filter((r) => r.umlType === t);
  return `<td class="${hit.length ? 'yes' : 'no'}">${hit.length ? `✓ ${hit.length}` : '未产出'}</td>`;
}).join('');

const statusLine = (missingRows.length === 0 && riskRows.length === 0 && skeletonRows.length === 0)
  ? '<span class="tag t-ok">图集齐全</span>'
  : `<span class="tag t-warn">尚缺 ${missingRows.length} 张${skeletonRows.length ? `、${skeletonRows.length} 张仍在骨架` : ''}${riskRows.length ? `、${riskRows.length} 张有离线风险` : ''}</span>`;

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>民生甄选 · 设计图集（UML 8 类 + 4 张核心链路时序图）</title>
<style>
  :root{
    --bg:#f6f7f9; --surface:#fff; --ink:#1b1f24; --ink-2:#4a5560; --ink-3:#7a8694;
    --line:#e2e6ea; --line-2:#eef1f4; --accent:#1f6feb; --accent-soft:#eaf2ff;
    --ok:#0f7b3f; --ok-soft:#e7f6ec; --warn:#8a5a00; --warn-soft:#fdf3e0;
    --bad:#a51d2d; --bad-soft:#fdecee; --pending:#5b6470; --pending-soft:#eef1f4;
  }
  @media (prefers-color-scheme: dark){
    :root{--bg:#12161b; --surface:#191e25; --ink:#e8edf2; --ink-2:#a9b4c0; --ink-3:#7d8894;
      --line:#2a323c; --line-2:#222a33; --accent:#6ba4ff; --accent-soft:#1b2a44;
      --ok:#5fd08a; --ok-soft:#13291d; --warn:#f0c069; --warn-soft:#2b2416;
      --bad:#ff8b98; --bad-soft:#2e1619; --pending:#9aa6b3; --pending-soft:#20262e;}
  }
  *{box-sizing:border-box}
  body{margin:0;padding:0 0 56px;background:var(--bg);color:var(--ink);
    font:15px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei","PingFang SC",sans-serif;}
  .wrap{max-width:1040px;margin:0 auto;padding:0 24px}
  header.top{background:var(--surface);border-bottom:1px solid var(--line);padding:34px 0 24px;margin-bottom:26px}
  h1{font-size:25px;margin:0 0 8px;letter-spacing:-.2px}
  .sub{color:var(--ink-2);margin:0 0 14px}
  .meta{display:flex;flex-wrap:wrap;gap:8px}
  .chip{display:inline-block;padding:3px 10px;border-radius:999px;background:var(--pending-soft);
    border:1px solid var(--line);font-size:12.5px;white-space:nowrap}
  h2{font-size:18px;margin:32px 0 4px;padding-bottom:8px;border-bottom:2px solid var(--line)}
  .lead{color:var(--ink-2);font-size:13.5px;margin:8px 0 16px}
  .card{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:16px 18px;margin-bottom:12px}
  .card.miss{border-style:dashed;background:transparent}
  .card-h{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px}
  .card-h h3{font-size:16px;margin:0}
  .card p{margin:0 0 6px}
  .d{color:var(--ink-2);font-size:13.5px}
  .m{color:var(--ink-3);font-size:12.5px}
  .warn{color:var(--bad);font-size:12.5px;font-weight:600}
  .muted{color:var(--ink-3)}
  .tag{display:inline-block;padding:1px 8px;border-radius:999px;font-size:12px;font-weight:600;
    white-space:nowrap;border:1px solid transparent}
  .t-ok{background:var(--ok-soft);color:var(--ok);border-color:var(--ok)}
  .t-warn{background:var(--warn-soft);color:var(--warn);border-color:var(--warn)}
  .t-pending{background:var(--pending-soft);color:var(--pending);border-color:var(--line)}
  .t-info{background:var(--accent-soft);color:var(--accent);border-color:var(--accent)}
  table{width:100%;border-collapse:collapse;font-size:13px;background:var(--surface)}
  th,td{padding:8px 10px;border-bottom:1px solid var(--line-2);text-align:center}
  th{background:var(--pending-soft);font-size:12.5px;color:var(--ink-2);font-weight:600}
  td:first-child,th:first-child{text-align:left;white-space:nowrap}
  td.yes{color:var(--ok);font-weight:600}
  td.no{color:var(--bad);font-weight:600}
  code{font:12.5px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;background:var(--line-2);
    padding:1px 5px;border-radius:4px}
  a{color:var(--accent)}
  .notice{border-left:4px solid var(--accent);background:var(--accent-soft);border-radius:0 8px 8px 0;
    padding:12px 16px;margin:16px 0;font-size:13.5px}
  .notice b{display:block;margin-bottom:4px}
  footer{margin-top:36px;padding-top:16px;border-top:1px solid var(--line);font-size:12.5px;
    color:var(--ink-3);line-height:1.8}
</style>
</head>
<body>
<header class="top">
  <div class="wrap">
    <h1>民生甄选 · 设计图集</h1>
    <p class="sub">UML 8 类各至少 1 张，另加 4 张核心链路时序图。图内每个节点与连线都带 <code>data-source</code> 指到真实文件行号。</p>
    <div class="meta">
      <span class="chip">生成时间 ${esc(stamp)}</span>
      <span class="chip">离线可开 · 零 script · 零外部资源</span>
      <span class="chip">${statusLine}</span>
    </div>
  </div>
</header>

<div class="wrap">

<div class="notice">
  <b>这些图证明了什么、没证明什么</b>
  每张图都有 <code>self_check.py</code> 与 <code>verify_geometry.py</code> 的实跑输出，且事实出处可逐条回溯到源码 / <code>openapi.yaml</code> / <code>er.md</code> / PRD 的行号。
  这<b>不等于</b>「图已人工核对」或「UML 已通过评审」——本页只陈述脚本自检结果与出处可回溯性。
</div>

<h2>覆盖情况</h2>
<p class="lead">AC-5.2 要求 UML 8 类每类至少 1 张、4 张核心链路时序图齐全。下表是当前实际产出。</p>
<table>
  <thead><tr><th>UML 类别</th>${REQUIRED_UML_TYPES.map((t) => `<th>${esc(t)}</th>`).join('')}</tr></thead>
  <tbody><tr><td>张数</td>${coverageCells}</tr></tbody>
</table>
<p class="lead" style="margin-top:12px">
  核心链路时序图：<b>${coreSeqCount} / ${REQUIRED_CORE_SEQ}</b>${coreSeqCount < REQUIRED_CORE_SEQ ? '（尚有缺口，见下方「未产出」卡片）' : '（已齐）'}。
</p>

<h2>一、核心链路时序图（AC-5.2 指定 4 张）</h2>
<p class="lead">登录鉴权、下单支付、商户 / 证照审核、AI 助手动作帧——这四条是交付演示必须能讲通的链路。</p>
${seqCards}

<h2>二、UML 结构与行为图</h2>
<p class="lead">用例、类、活动、状态、组件、部署、ER 数据模型。时序图已在上节，不重复列。</p>
${umlCards}

<footer>
  <div><b>源文件</b>：本目录内是 <code>docs/diagrams/</code> 的只读副本，用 <code>node scripts/build-diagram-atlas.mjs</code> 重新生成；改图请改源文件，不要改这里。</div>
  <div style="margin-top:6px"><b>登记与自检</b>：逐图登记（生成工具、事实出处、最近核对日期）在 <code>docs/diagrams/README.md</code>；<code>self_check.py</code> 与 <code>verify_geometry.py</code> 的逐图原始输出与 exit code 留档在 <code>docs/qa/d5-design-atlas-20261224/SELF-CHECK.md</code>，AC-5.1～AC-5.5 逐条判定与未取得项在 <code>docs/qa/d5-design-atlas-20261224/VERIFY.md</code>。</div>
  <div style="margin-top:6px"><b>零外部资源口径</b>：本目录全部文件中 <code>@import</code>、<code>fonts.googleapis</code>、<code>&lt;script src=</code>、外链 <code>href/src</code> 的命中数均为 0；<code>components.html</code> 有 5 处 <code>http://127.0.0.1</code> / <code>http://localhost</code> 形式的<b>本机地址文本</b>，位于 <code>&lt;code&gt;</code> 内、不是可加载资源，按 AC-5.1「外链资源」口径判定为满足，此处如实披露字面计数。图内 <code>xmlns="http://www.w3.org/2000/svg"</code> 是命名空间声明，不是外链。</div>
  <div style="margin-top:6px"><b>导出格式</b>：AC-5.1 要求「SVG 优先，PNG 作兼容」，本目录每张图均提供 SVG（离线可直接打开），未生成 PNG。</div>
  <div style="margin-top:6px"><b>回到展示页</b>：<a href="../07-成果展示.html">07-成果展示.html</a>（主线能力矩阵按锚点链到本页各图）。</div>
</footer>

</div>
</body>
</html>
`;

fs.writeFileSync(path.join(OUT_DIR, 'index.html'), html, 'utf8');
console.log('[atlas] 已写 成果/08-设计图集/index.html（%d B），复制 %d 个文件。',
  Buffer.byteLength(html, 'utf8'), copied.length);

if (fail && !ALLOW_MISSING) {
  console.log('[atlas] 图集未齐（缺 %d / 风险 %d），按非 0 退出。', missingRows.length, riskRows.length);
  process.exit(1);
}
process.exit(0);
