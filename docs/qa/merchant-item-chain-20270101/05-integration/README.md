# 05-integration · 收尾集成验证证据索引

- 日期：2027-01-01（Asia/Shanghai）
- 基线：`6910607`（未 commit/push、未勾 `tasks.md`）
- 本目录是 tasks 9.1–9.3（两端走查、AC 判定表、收口校验）的证据包；不含业务实现改动。

## 先看这两份

- **[AC-判定表.md](AC-判定表.md)**：AC-01…AC-34 逐条结论（通过 28 / 不通过 5 / 不适用未走查 1）、证据路径/行号、限制说明。
- **[REPORT.md](REPORT.md)**：环境与启动方式、走查过程、校验原始数字、缺陷/观察、覆盖率、内存与清理、未做项、Git 记录说明。

## 目录结构

| 路径/分类 | 内容 |
| --- | --- |
| `AC-判定表.md` | 9.2 判定表（34 条 AC） |
| `REPORT.md` | 收尾集成验证报告 |
| `README.md` | 本索引（含 SHA 复算方法） |
| `SHA256SUMS` | 本目录全部证据文件的 SHA-256 清单（node crypto 生成，**不含自身**） |
| `openspec-validate.log`、`openspec-validate-final.log` | 9.3 `npx --no-install openspec validate --all --strict` 原始输出与退出码（36 passed / 0 failed / EXIT=0） |
| `doc-consistency.log`、`doc-consistency-final.log` | 9.3 `node scripts/check-doc-consistency.mjs` 原始输出与退出码（PASS 19 / FAIL 0 / SKIP 3 / EXIT=0） |
| `ui-pc-1002-result.json`、`ui-pc-1003-part1-result.json`、`ui-pc-1003-part2-result.json`、`ui-pc-1003-recheck-result.json` | PC 端 1002 商户上架、1003 监管核验/商品审核的自动化走查结果（按 `steps.AC-xx` 索引） |
| `ui-pc-1005-result.json` | PC 端 1005 真实验证码登录 + 入驻/字段/OCR/提交/重复执照/文案走查结果 |
| `ui-pc-1005-unbound-products-result.json` | 1005 未绑定供应商进入商品列表的 DOM/按钮/请求结果（AC-17） |
| `h5-walk-result.json`、`h5-ac07-result.json` | H5 消费者端默认轮与夹具轮结果（AC-01…AC-07） |
| `requests/` | 真实 HTTP 请求/响应日志：API 旁证（`api-*.log`）与浏览器抓取（`ui-*.log`），共 26 个文件（含 3 个 `_summary*.json`） |
| `screenshots/` | 30 张截图：H5-01…H5-06（6 张）、PC-01…PC-24（24 张）；**全部未经人工目视核对**，页面结论以 DOM/文本/请求日志为准 |
| `captcha/` | 真实验证码图片、ACC 验证码响应、UI 登录记录（`*-login.json` 的 `captchaSha256` 已与对应 `ui-*-captcha.png` 实算一致） |
| `coverage-diff-result.json` | AC-32 覆盖率归因结果：行 147/150=98.00%、分支 53/56=94.64%、方法 77/77=100%，含 `scopeNote`、`limitation` |
| `coverage-diff.mjs` | 覆盖率归因脚本副本（产出行/分支；方法覆盖基于同一 class 列表对 JaCoCo XML `<method>` 汇总，数值见 JSON 的 `methodCoverage`）；运行依赖 git 与 `services/*/target/site/jacoco/jacoco.xml` |
| `ac30-regression-result.json`、`prod-items-review-shape-check.json`、`cred-audit-pending-mask-check.json` | 契约/回归/脱敏/列表结构核验结果 |
| `db-*.log`、`db-*.tsv` | MySQL 查询原始输出：账号实名与绑定（AC-14/15）、夹具前后（`db-before/after`）、AC-07 临时改库与恢复、1005 清理、最终状态 `db-final.tsv` |
| `precond-verify.txt` | `seed-merchant-item-chain-precond.mjs --verify` 原始输出（执行前计数与受保护行 sha256） |
| `mem-before.txt`、`mem-after.txt`、`default-recommend-empty-prod.log` | 起栈前/清理后整份内存实测；默认推荐快照为空的 prod 日志摘录 |
| `h5-fixture-supplier-mapping.log`、`cache-refresh-recommend.log` | 夹具写入/恢复记录与推荐缓存刷新日志 |
| `git-status-final.txt`、`git-diff-stat-final.txt`、`git-history-protection.txt` | 最终工作区状态、diff stat、旧证据与 tasks.md 保护性 diff 的输出及退出码 |

## SHA256SUMS 复核

清单每行格式为 `<sha256>  <相对本目录路径>`，由 Node `crypto` 生成，覆盖本目录生成时的全部文件（**不含 `SHA256SUMS` 自身**；子目录递归包含）。在仓库根执行：

```bash
node --input-type=module - <<'EOF'
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const dir = 'docs/qa/merchant-item-chain-20270101/05-integration';
let bad = 0, n = 0;
for (const line of fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8').split('\n')) {
  if (!line.trim()) continue;
  const m = line.match(/^([0-9a-f]{64})  (.+)$/);
  if (!m) { console.log('BAD LINE', line); bad++; continue; }
  const f = path.join(dir, m[2]);
  const actual = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  n++;
  if (actual !== m[1]) { console.log('MISMATCH', m[2], actual, m[1]); bad++; }
}
console.log(`checked ${n} files, mismatches ${bad}`);
process.exit(bad ? 1 : 0);
EOF
```

## 限制与注意

- **所有 30 张截图未经人工目视核对**（模型不支持看图）；截图文件名如 `PC-24-1005-未绑定供应商-上架入口禁用.png` 沿用脚本标签，实际按钮 `disabled:false`，以 `ui-pc-1005-unbound-products-result.json:56` 为准。
- 走查使用了 3 个运行期 shim（PC 验证码字段镜像、CSP bypass、mock OSS CORS 响应头）与 1 处运行期请求体改写（AC-20 `supplierId→s_9999`），均未改产品代码；对应产品缺陷已记入 REPORT §6。
- H5 的 AC-03…AC-07 为夹具轮；默认推荐快照为空是 AC-02 不通过原因。
- 微信开发者工具本轮未启动，无小程序端请求日志/截图（AC-33 不通过）；AC-14 无未实名账号（不适用未走查）。
- 本轮未重跑全量 `mvn test` / `pnpm test`；AC-32 为提交后 JaCoCo 报告的 diff 行归因，不是官方 diff-cover。
- 证据生成时间：2027-01-01；最终校验日志时间见各文件头。`SHA256SUMS` 在全部证据写完（含本 README、判定表、报告与 git 记录）后生成。
- 不代替验收官结论；本目录只陈述实测与判定。
