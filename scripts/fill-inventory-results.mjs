#!/usr/bin/env node
// W165 / 4.3 清单：将 inventory-results.json 的 44 条结论回写到
// 成果/03-测试截图/inventory.md 的「实测结果（可用性）」列。
// 只替换第 7 列（每行最后一个单元格），不改表头、其他列或文件头。
// 用法：node scripts/fill-inventory-results.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MD_PATH = path.join(repoRoot, '成果/03-测试截图/inventory.md');
const JSON_PATH = path.join(repoRoot, '成果/03-测试截图/inventory-results.json');
const ALLOWED = new Set(['通过', '未通过', '受限']);

const sha16 = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
const countLines = (text) => (text.match(/\n/g) || []).length;
const histogram = (rows) => {
  const h = { 通过: 0, 未通过: 0, 受限: 0 };
  for (const r of rows) h[r] = (h[r] || 0) + 1;
  return h;
};

function fail(message) {
  console.error(`[fill-inventory-results] ${message}`);
  process.exit(1);
}

const results = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));
const items = results.items;
if (!Array.isArray(items) || items.length !== 44) fail(`inventory-results.json 应含 44 条，实际 ${items?.length}`);

const ordered = [...items].sort((a, b) => Number(a['序号']) - Number(b['序号']));
for (const item of ordered) {
  const seq = Number(item['序号']);
  const conclusion = item['结论'];
  if (!Number.isInteger(seq) || seq < 1 || seq > 44) fail(`非法序号：${item['序号']}`);
  if (!ALLOWED.has(conclusion)) fail(`序号 ${seq} 非法结论：${conclusion}`);
}
for (let n = 1; n <= 44; n += 1) if (Number(ordered[n - 1]['序号']) !== n) fail(`序号不是 1..44 连续：缺少或乱序 ${n}`);

const beforeBuf = fs.readFileSync(MD_PATH);
const beforeText = beforeBuf.toString('utf8');
const beforeSha16 = sha16(beforeBuf);
const eol = beforeText.includes('\r\n') ? '\r\n' : '\n';
const rawLines = beforeText.split(/\r?\n/);

// 数据行：inventory.md 每个页面内序号从 1 重新编号，因此按文档顺序与 JSON 的全局序号 1..44 一一对应。
// 第 7 列为每行最后一个单元格（7 列共 9 段 split，首尾为空）。
let matched = 0;
const changedLines = [];
const outLines = rawLines.map((line, idx) => {
  if (!line.startsWith('|')) return line;
  const parts = line.split('|');
  if (parts.length !== 9) return line;
  if (!/^\d+$/.test(parts[1].trim())) return line;
  const globalSeq = matched + 1;
  if (globalSeq > 44) fail(`inventory.md 数据行超过 44（第 ${idx + 1} 行）`);
  const conclusion = ordered[globalSeq - 1]['结论'];
  const oldCell = parts[7].trim();
  const newCell = ` ${conclusion} `;
  matched += 1;
  if (oldCell !== conclusion) changedLines.push({ line: idx + 1, seq: globalSeq, from: oldCell, to: conclusion });
  parts[7] = newCell;
  return parts.join('|');
});

if (matched !== 44) fail(`inventory.md 中找到 ${matched} 个数据行，预期 44`);

const afterText = outLines.join(eol);
const afterBuf = Buffer.from(afterText, 'utf8');

console.log('[fill-inventory-results] 目标：' + path.relative(repoRoot, MD_PATH));
console.log(`改前：bytes=${beforeBuf.length} lines=${countLines(beforeText)} sha16=${beforeSha16}`);
console.log(`改后：bytes=${afterBuf.length} lines=${countLines(afterText)} sha16=${sha16(afterBuf)}`);
console.log(`数据行：匹配 ${matched}/44；实际改动 ${changedLines.length} 行`);
const oldHist = histogram(rawLines.map((l) => (l.startsWith('|') && l.split('|').length === 9 && /^\d+$/.test(l.split('|')[1].trim()) ? l.split('|')[7].trim() : null)).filter(Boolean));
console.log(`改前直方图（第7列原值）：${JSON.stringify(oldHist)}`);
console.log(`改后直方图：${JSON.stringify(histogram(items.map((x) => x['结论'])))}`);

// 二次校验：除第 7 列外所有行逐字符不变。
const beforeOther = rawLines.map((l) => (l.startsWith('|') && l.split('|').length === 9 && /^\d+$/.test(l.split('|')[1].trim()) ? l.split('|').slice(0, 7).join('|') + '|' + l.split('|')[8] : l));
const afterOther = outLines.map((l) => (l.startsWith('|') && l.split('|').length === 9 && /^\d+$/.test(l.split('|')[1].trim()) ? l.split('|').slice(0, 7).join('|') + '|' + l.split('|')[8] : l));
if (beforeOther.some((l, i) => l !== afterOther[i])) fail('除第 7 列外出现意外变更，已中止，未写入');
if (rawLines.length !== outLines.length) fail('行数发生变化，已中止，未写入');

if (changedLines.length > 0) {
  fs.writeFileSync(MD_PATH, afterBuf);
  console.log(`已写入 ${changedLines.length} 行。`);
  for (const c of changedLines) console.log(`  行 ${c.line} 序号 ${c.seq}: ${c.from} -> ${c.to}`);
} else {
  console.log('无需改动（第 7 列已是目标结论）。');
}

console.log(`最终：bytes=${afterBuf.length} lines=${countLines(afterText)} sha16=${sha16(fs.readFileSync(MD_PATH))}`);
