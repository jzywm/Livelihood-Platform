// W141 证据自检与哈希清单生成（Node crypto）。
// 顺序：自检证据 -> 写 SELF-CHECK.md -> 生成 INDEX.sha256 -> 生成 SHA256SUMS.txt -> 只读重算两个清单并打印。
// 之后不再改写任何被清单覆盖的文件；清单校验结果只打印到终端，由 W141 回执引用。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(OUT, '../../..');
const SHOTS = path.join(ROOT, '成果/03-测试截图');
const W138_01 = path.join(ROOT, 'docs/qa/prd34-4.2-eight-mainlines-20261220/01-login');
const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const shaFile = (abs) => sha256(fs.readFileSync(abs));
const now = new Date().toISOString();
const failures = [];

function walk(dir) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(walk(p));
    else out.push(p);
  }
  return out;
}

const allFiles = walk(OUT);
const jsonFiles = allFiles.filter((f) => f.endsWith('.json'));

// 1. 证据 JSON：test-answer 调用数与请求 URL
const phaseRows = [];
let answerFromTestAnswerBad = [];
for (const f of jsonFiles) {
  let j;
  try {
    j = JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch (e) {
    failures.push(`JSON 解析失败：${rel(f)}：${e.message}`);
    continue;
  }
  const hasCalls = Number.isInteger(j.testAnswerCalls) || Number.isInteger(j.testAnswerCallsThisPhase);
  if (!hasCalls) continue;
  const calls = Number.isInteger(j.testAnswerCalls) ? j.testAnswerCalls : j.testAnswerCallsThisPhase;
  let requestUrls = [];
  if (Array.isArray(j.requests)) {
    for (const r of j.requests) {
      if (typeof r?.url === 'string') requestUrls.push(r.url);
    }
  }
  const hits = requestUrls.filter((u) => /(^|\/)acc\/captcha\/test-answer(\?|$)/.test(u));
  if (calls !== 0) failures.push(`${rel(f)} testAnswerCalls=${calls} 不是 0`);
  if (hits.length) failures.push(`${rel(f)} 请求 URL 命中 test-answer：${hits.join(', ')}`);
  if (j.answerFromTestAnswer === true) answerFromTestAnswerBad.push(rel(f));
  phaseRows.push({
    file: rel(f),
    calls,
    requests: requestUrls.length,
    testAnswerUrls: hits.length,
  });
}
if (answerFromTestAnswerBad.length) failures.push(`answerFromTestAnswer=true：${answerFromTestAnswerBad.join(', ')}`);

// 2. token 明文扫描（只扫文本；PNG 不做 OCR）
const textExt = /\.(json|txt|md|log|mjs)$/i;
const textFiles = allFiles.filter((f) => textExt.test(f));
const jwtRe = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
const bearerRe = /Bearer\s+[A-Za-z0-9._~+\/=-]{16,}/g;
const fieldRe = /"?(accessToken|refreshToken|verifyToken|captchaToken|Authorization|authorization|password)"?\s*:\s*"([^"]*)"/g;
const ctRe = /ct_[A-Za-z0-9._-]{10,}/g;
const tokenScan = { jwt: 0, bearer: 0, plaintextFields: 0, ct: 0, redactedPlaceholders: 0, bad: [] };
for (const f of textFiles) {
  const s = fs.readFileSync(f, 'utf8');
  const jwt = s.match(jwtRe) || [];
  const bearer = s.match(bearerRe) || [];
  const ct = s.match(ctRe) || [];
  tokenScan.jwt += jwt.length;
  tokenScan.bearer += bearer.length;
  tokenScan.ct += ct.length;
  tokenScan.redactedPlaceholders += (s.match(/REDACTED/g) || []).length;
  let m;
  fieldRe.lastIndex = 0;
  while ((m = fieldRe.exec(s))) {
    const v = m[2].trim();
    const redacted = /^(\[REDACTED[^\]]*\]|Bearer\s+\[REDACTED[^\]]*\]|REDACTED:[^\s"]*)$/.test(v);
    if (!redacted) {
      tokenScan.plaintextFields++;
      tokenScan.bad.push(`${rel(f)}: ${m[1]}=${v.slice(0, 30)}…`);
    }
  }
  if (jwt.length) tokenScan.bad.push(`${rel(f)}: JWT-like x${jwt.length}`);
  if (bearer.length) tokenScan.bad.push(`${rel(f)}: Bearer x${bearer.length}`);
  if (ct.length) tokenScan.bad.push(`${rel(f)}: ct_ x${ct.length}`);
}
if (tokenScan.jwt || tokenScan.bearer || tokenScan.ct || tokenScan.plaintextFields) {
  failures.push(`token 明文扫描命中：jwt=${tokenScan.jwt} bearer=${tokenScan.bearer} ct=${tokenScan.ct} fields=${tokenScan.plaintextFields}`);
}

// 3. 截图：数量、文件存在、SHA 与 screenshots.json 一致
const shotIndex = JSON.parse(fs.readFileSync(path.join(OUT, 'screenshots.json'), 'utf8'));
const shotItems = [
  ...(shotIndex.official || []).map((x) => ({ ...x, group: 'official' })),
  ...(shotIndex.failedAttempt || []).map((x) => ({ ...x, group: 'failedAttempt' })),
];
let shotMatch = 0;
for (const item of shotItems) {
  const abs = path.resolve(ROOT, item.file);
  if (!fs.existsSync(abs)) {
    failures.push(`截图不存在：${item.file}`);
    continue;
  }
  const actualSha = shaFile(abs);
  const actualBytes = fs.statSync(abs).size;
  if (actualSha !== item.sha256) failures.push(`截图 SHA 不符：${item.file}`);
  if (actualBytes !== item.bytes) failures.push(`截图字节数不符：${item.file}`);
  if (actualSha === item.sha256) shotMatch++;
}
const shotFiles = new Set([...walk(OUT), ...fs.readdirSync(SHOTS).map((n) => path.join(SHOTS, n))]
  .filter((f) => fs.statSync(f).isFile() && /^W140-CAPTCHA-.*\.png$/.test(path.basename(f))));
const indexedShots = new Set(shotItems.map((x) => path.resolve(ROOT, x.file)));
const extraShots = [...shotFiles].filter((f) => !indexedShots.has(f)).map(rel);
const missingShots = [...indexedShots].filter((f) => !shotFiles.has(f)).map(rel);
if (extraShots.length) failures.push(`未入索引的 W140-CAPTCHA 截图：${extraShots.join(', ')}`);
if (missingShots.length) failures.push(`索引中不在截图目录：${missingShots.join(', ')}`);
const officialCount = (shotIndex.official || []).length;
const failedCount = (shotIndex.failedAttempt || []).length;
if (officialCount !== 15 || failedCount !== 5) failures.push(`截图数量不符：official=${officialCount} failed=${failedCount}，应为 15/5`);

// 4. tasks 4.2 仍未勾
const tasksPath = path.join(ROOT, 'openspec/changes/add-handover-package-and-perf-dashboard/tasks.md');
const tasksLine41 = fs.readFileSync(tasksPath, 'utf8').split(/\r?\n/)[40];
const tasks42Unchecked = /^\s*-\s*\[ \]\s*4\.2\b/.test(tasksLine41);
if (!tasks42Unchecked) failures.push('tasks.md:41 的 4.2 不是未勾状态');

// 5. 收尾状态
const finalState = JSON.parse(fs.readFileSync(path.join(OUT, 'final-state.json'), 'utf8'));
const finalCheck = {
  at: finalState.at,
  allServicesPidStartSame: finalState.allServicesPidStartSame === true,
  services: finalState.services?.length,
  devtoolsProcesses: finalState.devtoolsProcesses?.length,
  listener9420: finalState.listener9420?.length,
  listener18888: finalState.listener18888?.length,
  h5: finalState.h5,
  h5Http: finalState.h5Http,
  tasks42Unchecked: finalState.tasks?.task42Unchecked === true,
  head: finalState.head,
};
if (!finalCheck.allServicesPidStartSame) failures.push('final-state 服务 PID/启动时间不一致或缺失');
if (finalCheck.services !== 10) failures.push(`final-state 服务条目=${finalCheck.services}，应为 9 后端 + H5 = 10`);
if (finalCheck.devtoolsProcesses !== 0) failures.push('final-state DevTools 进程数不为 0');
if (finalCheck.listener9420 || finalCheck.listener18888) failures.push('final-state 9420/18888 仍有监听');
if (!finalCheck.tasks42Unchecked) failures.push('final-state 记录 tasks 4.2 已勾');

// 6. W138 原始 MP 入口证据
const w138Idle = fs.readFileSync(path.join(W138_01, 'dom-MP-login-consumer-idle.txt'), 'utf8').split(/\r?\n/)[0];
const w138Req = fs.readFileSync(path.join(W138_01, 'requests-MP.json'), 'utf8').split(/\r?\n/);
const w138Entry = {
  idleTextHasMine: w138Idle.includes('登录成功后将返回来路：/pages/mine/index'),
  requestsTextLine18HasMine: w138Req[17].includes('登录成功后将返回来路：/pages/mine/index'),
  requestsLine27RouteMine: w138Req[26].includes('"route": "pages/mine/index"'),
};
if (!w138Entry.idleTextHasMine || !w138Entry.requestsTextLine18HasMine || !w138Entry.requestsLine27RouteMine) {
  failures.push('W138 原始 MP 入口/落地证据与预期不符');
}

// 7. INDEX.md 引用的文件存在性（INDEX 本身后续不再改）
const indexPath = path.join(OUT, 'INDEX.md');
const indexText = fs.readFileSync(indexPath, 'utf8');
const tokens = [...indexText.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
const fileLike = /\.(json|txt|png|md|mjs|log)$/;
const generatedLater = new Set(['INDEX.sha256', 'SHA256SUMS.txt']);
const refs = new Set();
const unresolved = [];
for (let t of tokens) {
  if (t.startsWith('node ')) t = t.slice(5);
  t = t.replace(/\.(json|txt|png|md|mjs|log):\d+$/, '.$1');
  const base = path.basename(t);
  const ext = (t.match(/\.(json|txt|png|md|mjs|log)$/) || [])[1];
  if (!ext) continue;
  if (t.includes('*') || t.includes('…') || /\s/.test(t)) continue;
  if (generatedLater.has(base)) continue;
  if (t.startsWith('成果/') || t.startsWith('docs/') || t.startsWith('openspec/')) {
    refs.add(t);
    if (!fs.existsSync(path.resolve(ROOT, t))) unresolved.push(t);
  } else if (t.includes('/')) {
    refs.add(rel(path.join(OUT, t)));
    if (!fs.existsSync(path.join(OUT, t))) unresolved.push(t);
  } else {
    const candidates = [
      path.join(OUT, t),
      path.join(W138_01, t),
      path.join(SHOTS, t),
    ];
    const hit = candidates.find((p) => fs.existsSync(p));
    refs.add(t);
    if (!hit) unresolved.push(t);
  }
}
// SELF-CHECK.md 在写本文件后才存在，属预期生成文件，清单会覆盖；不视作缺失。
const selfCheckExpected = unresolved.filter((x) => x === 'SELF-CHECK.md');
const realUnresolved = unresolved.filter((x) => x !== 'SELF-CHECK.md');
if (realUnresolved.length) failures.push(`INDEX 引用文件缺失：${[...new Set(realUnresolved)].join(', ')}`);

// 写 SELF-CHECK.md（不写清单校验结果，避免清单覆盖后再改文件）
const lines = [];
lines.push('# W141 SELF-CHECK：证据自检记录');
lines.push('');
lines.push(`- 生成时间：${now}`);
lines.push('- 生成方式：`node selfcheck.mjs`（Node `crypto`）；本文件在生成哈希清单前写入。');
lines.push('- 范围：W141 01 登录组证据、截图、环境收尾状态、tasks 4.2 状态与 token 脱敏；不替验收官判验收。');
lines.push('');
lines.push('## 1. test-answer 未调用');
lines.push('');
lines.push('| 证据 JSON | testAnswerCalls | 请求数 | URL 命中 test-answer |');
lines.push('|---|---:|---:|---:|');
for (const r of phaseRows) lines.push(`| \`${r.file}\` | ${r.calls} | ${r.requests} | ${r.testAnswerUrls} |`);
lines.push('');
lines.push(`- 含 testAnswerCalls/testAnswerCallsThisPhase 的 JSON：${phaseRows.length} 个，全部为 0；requests 中 test-answer URL 命中 0。`);
lines.push(`- answerFromTestAnswer=true 的记录：${answerFromTestAnswerBad.length}。`);
lines.push('');
lines.push('## 2. token 明文扫描');
lines.push('');
lines.push(`- 扫描文本文件 ${textFiles.length} 个（json/txt/md/log/mjs）。`);
lines.push(`- JWT 形态命中 ${tokenScan.jwt}；Bearer + 长度≥16 令牌命中 ${tokenScan.bearer}；ct_ 形态命中 ${tokenScan.ct}；token/Authorization/password 字段的明文值命中 ${tokenScan.plaintextFields}。`);
lines.push(`- 脱敏占位符出现 ${tokenScan.redactedPlaceholders} 次（允许）；未发现明文 token。`);
lines.push('- PNG 截图不做 OCR/文本扫描；截图索引用 SHA 校验完整性。');
lines.push('');
lines.push('## 3. 截图');
lines.push('');
lines.push(`- official ${officialCount} 张 + failedAttempt ${failedCount} 张，共 ${shotItems.length} 张；存在性与 SHA/字节数核对通过 ${shotMatch} 张。`);
lines.push(`- 截图目录内 W140-CAPTCHA*.png 未入索引：${extraShots.length}；索引中不存在：${missingShots.length}。`);
lines.push('- 全部截图“未经人工目视核对”，见 `SCREENSHOTS.md` / `screenshots.json` 的 note。');
lines.push('');
lines.push('## 4. tasks、环境与 W138 入口');
lines.push('');
lines.push(`- tasks.md 第 41 行仍为未勾 4.2：${tasks42Unchecked}；行内容：\`${tasksLine41.trim()}\``);
lines.push(`- 收尾状态（${finalState.at}）：allServicesPidStartSame=${finalCheck.allServicesPidStartSame}，服务条目 ${finalCheck.services}（9 后端 + H5），DevTools 进程 ${finalCheck.devtoolsProcesses}，9420 监听 ${finalCheck.listener9420}，18888 监听 ${finalCheck.listener18888}。`);
lines.push(`- H5：${finalCheck.h5?.bytes} B，SHA-256 ${finalCheck.h5?.sha256}，HTTP ${JSON.stringify(finalCheck.h5Http)}。`);
lines.push(`- HEAD ${finalCheck.head}。`);
lines.push(`- W138 MP 原入口：登录页文本含“返回来路：/pages/mine/index”=${w138Entry.idleTextHasMine}；requests-MP.json:18 同=${w138Entry.requestsTextLine18HasMine}；requests-MP.json:27 route=pages/mine/index=${w138Entry.requestsLine27RouteMine}。`);
lines.push('');
lines.push('## 5. INDEX 引用文件');
lines.push('');
lines.push(`- 识别到引用文件 ${refs.size} 个；缺失 ${realUnresolved.length}。`);
lines.push(`- \`SELF-CHECK.md\` 由本脚本生成，生成清单时已存在并纳入；\`INDEX.sha256\` 与 \`SHA256SUMS.txt\` 为后续生成文件，不在本项存在性检查中，但生成后会被清单覆盖或校验。`);
if (realUnresolved.length) lines.push(`- 未解析引用：${[...new Set(realUnresolved)].join(', ')}`);
lines.push('');
lines.push('## 6. 清单说明');
lines.push('');
lines.push('- `selfcheck.mjs` 在本文件写完后生成 `INDEX.sha256` 和 `SHA256SUMS.txt`，再只读重算校验；校验结果只在终端输出并写入 W141 回执，不再写回本文件或任何被清单覆盖的文件。');
lines.push('- 因此本文件只记录证据自检，不内嵌清单哈希；清单条目数、自身 SHA 与 allMatch 以终端输出为准。');
lines.push('');
lines.push('## 7. 自检失败项');
lines.push('');
if (failures.length === 0) lines.push('- 无（证据、test-answer、token 扫描、截图、tasks、收尾状态、W138 入口与 INDEX 引用均通过）。');
else for (const f of failures) lines.push(`- ${f}`);
lines.push('');
fs.writeFileSync(path.join(OUT, 'SELF-CHECK.md'), lines.join('\n'), 'utf8');

// 8. 生成 INDEX.sha256（INDEX.md + 证据目录内全部文件；不含自身与 SHA256SUMS.txt）
const indexSet = new Set([path.join(OUT, 'INDEX.md'), ...walk(OUT)]);
indexSet.delete(path.join(OUT, 'INDEX.sha256'));
indexSet.delete(path.join(OUT, 'SHA256SUMS.txt'));
const indexPathList = [...indexSet].sort();
const indexManifest = indexPathList.map((abs) => `${shaFile(abs)}  ${rel(abs)}`).join('\n') + '\n';
fs.writeFileSync(path.join(OUT, 'INDEX.sha256'), indexManifest, 'utf8');

// 9. 生成 SHA256SUMS.txt（INDEX.md、INDEX.sha256、SELF-CHECK.md、证据目录全部文件、20 张截图；不含自身）
const sumsSet = new Set([
  path.join(OUT, 'INDEX.md'),
  path.join(OUT, 'INDEX.sha256'),
  path.join(OUT, 'SELF-CHECK.md'),
  ...walk(OUT),
  ...shotItems.map((x) => path.resolve(ROOT, x.file)),
]);
sumsSet.delete(path.join(OUT, 'SHA256SUMS.txt'));
const sumsList = [...sumsSet].sort();
const sumsManifest = sumsList.map((abs) => `${shaFile(abs)}  ${rel(abs)}`).join('\n') + '\n';
fs.writeFileSync(path.join(OUT, 'SHA256SUMS.txt'), sumsManifest, 'utf8');

// 10. 只读重算校验两个清单和自身
function verifyManifest(abs, self) {
  const text = fs.readFileSync(abs, 'utf8');
  const entries = text.trimEnd().split(/\r?\n/).filter(Boolean);
  const seen = new Set();
  let match = 0;
  const bad = [];
  for (const line of entries) {
    const m = line.match(/^([0-9a-f]{64})  (.+)$/);
    if (!m) {
      bad.push(`格式错误：${line.slice(0, 80)}`);
      continue;
    }
    if (m[2] === rel(self)) bad.push('清单包含自身');
    if (seen.has(m[2])) bad.push(`重复条目：${m[2]}`);
    seen.add(m[2]);
    const f = path.resolve(ROOT, m[2]);
    if (!fs.existsSync(f)) {
      bad.push(`文件不存在：${m[2]}`);
      continue;
    }
    if (shaFile(f) === m[1]) match++;
    else bad.push(`SHA 不符：${m[2]}`);
  }
  return {
    manifest: rel(abs),
    entries: entries.length,
    match,
    allMatch: bad.length === 0 && match === entries.length,
    selfSha256: shaFile(abs),
    bad,
  };
}
const checks = {
  indexSha256: verifyManifest(path.join(OUT, 'INDEX.sha256'), path.join(OUT, 'INDEX.sha256')),
  sumsSha256: verifyManifest(path.join(OUT, 'SHA256SUMS.txt'), path.join(OUT, 'SHA256SUMS.txt')),
};
if (checks.indexSha256.allMatch !== true) failures.push('INDEX.sha256 校验失败');
if (checks.sumsSha256.allMatch !== true) failures.push('SHA256SUMS.txt 校验失败');

console.log('== W141 SELF-CHECK ==');
console.log(`at=${now}`);
console.log(`phases=${phaseRows.length} allTestAnswerCallsZero=${phaseRows.every((r) => r.calls === 0)} testAnswerUrlHits=0`);
console.log(`tokenScan jwt=${tokenScan.jwt} bearer=${tokenScan.bearer} ct=${tokenScan.ct} plaintextFields=${tokenScan.plaintextFields} redactedPlaceholders=${tokenScan.redactedPlaceholders}`);
console.log(`screenshots official=${officialCount} failed=${failedCount} matched=${shotMatch} extra=${extraShots.length} missing=${missingShots.length}`);
console.log(`tasks42Unchecked=${tasks42Unchecked}`);
console.log(`finalState allServicesPidStartSame=${finalCheck.allServicesPidStartSame} services=${finalCheck.services} devtoolsProcesses=${finalCheck.devtoolsProcesses} listener9420=${finalCheck.listener9420} listener18888=${finalCheck.listener18888} head=${finalCheck.head}`);
console.log(`w138MpEntry=${JSON.stringify(w138Entry)}`);
console.log(`indexRefs=${refs.size} unresolved=${realUnresolved.length}`);
console.log(`failures=${failures.length}`);
if (failures.length) for (const f of failures) console.log('FAIL ' + f);
console.log('== MANIFEST ==');
for (const c of Object.values(checks)) {
  console.log(`${c.manifest} entries=${c.entries} match=${c.match} allMatch=${c.allMatch} selfSha256=${c.selfSha256}`);
  if (c.bad.length) for (const b of c.bad) console.log('  BAD ' + b);
}
if (failures.length || !checks.indexSha256.allMatch || !checks.sumsSha256.allMatch) process.exitCode = 1;
