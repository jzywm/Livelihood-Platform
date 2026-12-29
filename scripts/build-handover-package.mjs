#!/usr/bin/env node
/**
 * 生成 PRD 34 §8 冻结结构的 `成果/` 交付目录。
 *
 * 文件归属：
 * - 01-可视化看板.html、02-压测报告.md、02-原始数据/ 的内容由后端 6.x/7.x 生成；
 *   本脚本只在缺失时建占位/目录，已存在绝不覆盖。
 * - 03-测试截图/、04-演示录屏/ 只建目录与缺失时写说明，绝不删除/覆盖已有素材。
 * - 05-需求与设计文档/ 从 PRD 与 openspec change 刷新复制。
 * - 06-启动包/ 复制 scripts/handover/ 下的脚本与说明，保留已有 h5/ 产物。
 * - 根 README.md 每次重建。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '..')
const outDir = path.join(repoRoot, '成果')

const changeName = 'add-handover-package-and-perf-dashboard'
const prdSource = path.join(
  repoRoot,
  'docs',
  'requirements',
  '34-交付打包与压测可视化需求.md',
)
const changeSource = path.join(repoRoot, 'openspec', 'changes', changeName)

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function writeIfMissing(file, content) {
  if (fs.existsSync(file)) return false
  ensureDir(path.dirname(file))
  fs.writeFileSync(file, content, 'utf8')
  return true
}

/**
 * 逐文件复制目录。
 * 注意：本机 Node v24.8.0 的 fs.cpSync 在目标目录不存在且路径含中文时会静默不复制，
 * 因此这里显式 mkdir + copyFile，便于失败时抛出明确错误。
 */
function copyDirRecursive(srcDir, dstDir) {
  ensureDir(dstDir)
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name)
    const dst = path.join(dstDir, entry.name)
    if (entry.isDirectory()) {
      copyDirRecursive(src, dst)
    } else if (entry.isFile()) {
      fs.copyFileSync(src, dst)
    } else {
      throw new Error(`不支持的源条目类型：${src}`)
    }
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MiB`
}

function fileStatus(file) {
  if (!fs.existsSync(file)) return '缺失'
  const st = fs.statSync(file)
  return `${formatBytes(st.size)}（${new Date(st.mtimeMs).toISOString()}）`
}

function countFiles(dir) {
  if (!fs.existsSync(dir)) return 0
  let count = 0
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) count += countFiles(path.join(dir, entry.name))
    else count += 1
  }
  return count
}

if (!fs.existsSync(prdSource)) throw new Error(`缺少 PRD：${prdSource}`)
if (!fs.existsSync(changeSource)) throw new Error(`缺少 openspec change：${changeSource}`)

ensureDir(outDir)

// 02-原始数据/：只建目录，内容归后端 6.x/7.x。
ensureDir(path.join(outDir, '02-原始数据'))

// 01/02：已存在绝不覆盖；缺失时写占位。
if (
  writeIfMissing(
    path.join(outDir, '01-可视化看板.html'),
    `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>占位：可视化看板</title></head>
<body style="font-family:system-ui;padding:32px;line-height:1.7">
  <h1>占位文件：01-可视化看板.html</h1>
  <p>该文件由后端 6.x/7.x 的看板生成脚本产出。当前生成时该文件尚不存在，本文件仅为占位，不代表压测结论。</p>
</body>
</html>
`,
  )
) {
  console.log('[build] 01-可视化看板.html 不存在，已写入占位（未覆盖任何既有文件）。')
} else {
  console.log('[build] 01-可视化看板.html 已存在，跳过（不覆盖）。')
}

if (
  writeIfMissing(
    path.join(outDir, '02-压测报告.md'),
    `# 占位：压测报告

> 当前生成时该文件尚不存在。本文件仅为占位，不代表压测结论。
> 正式报告由后端 6.x/7.x 根据实测数据生成。
`,
  )
) {
  console.log('[build] 02-压测报告.md 不存在，已写入占位（未覆盖任何既有文件）。')
} else {
  console.log('[build] 02-压测报告.md 已存在，跳过（不覆盖）。')
}

// 03/04：只建目录与缺失时的说明；已有截图/录屏一律保留。
ensureDir(path.join(outDir, '03-测试截图'))
ensureDir(path.join(outDir, '04-演示录屏'))
if (
  writeIfMissing(
    path.join(outDir, '03-测试截图', 'README.md'),
    `# 03-测试截图

由测试/人工放入。命名建议：\`路径1-未登录点我的.png\`、\`路径2-登录后我的.png\` 等。
当前尚未放入截图；未实测项按 PRD 34 design D8 如实标注，不用旧截图冒充。
`,
  )
) {
  console.log('[build] 已创建 03-测试截图/README.md。')
}
if (
  writeIfMissing(
    path.join(outDir, '04-演示录屏', 'README.md'),
    `# 04-演示录屏

由人工放入；命名建议：\`演示录屏-01.mp4\`。
当前尚未放入录屏。若录屏包含真实手机号、令牌或数据库口令，不得直接放入交付包。
`,
  )
) {
  console.log('[build] 已创建 04-演示录屏/README.md。')
}

// 05：每次从源刷新 PRD 与 openspec change，保证与仓库签字版本一致。
const docsDir = path.join(outDir, '05-需求与设计文档')
ensureDir(docsDir)
fs.copyFileSync(prdSource, path.join(docsDir, 'PRD34-交付打包与压测可视化需求.md'))
const openspecTarget = path.join(docsDir, `openspec-${changeName}`)
fs.rmSync(openspecTarget, { recursive: true, force: true })
copyDirRecursive(changeSource, openspecTarget)
console.log('[build] 已刷新 05-需求与设计文档/（PRD 34 + openspec change 四件套与 specs）。')

// 06：复制启动/停止/种子脚本与说明；不要复制 scripts/seed-demo-data.mjs 本身。
const packageDir = path.join(outDir, '06-启动包')
ensureDir(packageDir)
const handoverSource = path.join(scriptDir, 'handover')
for (const file of [
  'start-demo.mjs',
  'stop-demo.mjs',
  'seed-demo.mjs',
  'serve-h5.mjs',
  'README.md',
]) {
  const from = path.join(handoverSource, file)
  if (!fs.existsSync(from)) throw new Error(`缺少启动包源文件：${from}`)
  fs.copyFileSync(from, path.join(packageDir, file))
}
const h5Dir = path.join(packageDir, 'h5')
ensureDir(h5Dir)
// 仅当 h5 产物尚未落地时才写占位说明：一旦 index.html 存在（3.2 单文件产物），
// 本目录必须是产物本身的文件集合，不得混入 README，否则交付副本与构建产物不再逐一对应。
const h5HasArtifact = fs.existsSync(path.join(h5Dir, 'index.html'))
if (
  !h5HasArtifact &&
  writeIfMissing(
    path.join(h5Dir, 'README.md'),
    `# h5：H5 静态站目录（占位）

当前为占位，**未实测**。\`apps/miniprogram/dist/build/h5\` 尚不存在，PRD 34 的 3.x
受 P0 \`fix-miniprogram-uni-runtime\` 闸门阻塞。

3.x 完成后，把 H5 构建产物（至少包含 \`index.html\`）复制到本目录；
\`start-demo.mjs\` 会自动检测 \`index.html\` 并在 \`http://127.0.0.1:5173/\` 启动静态站。
`,
  )
) {
  console.log('[build] 已创建 06-启动包/h5/README.md（未实测占位）。')
}
console.log('[build] 已刷新 06-启动包/ 脚本与说明（保留已有 h5/ 内容）。')

const status = {
  board: fileStatus(path.join(outDir, '01-可视化看板.html')),
  report: fileStatus(path.join(outDir, '02-压测报告.md')),
  rawCount: countFiles(path.join(outDir, '02-原始数据')),
  screenshotCount: countFiles(path.join(outDir, '03-测试截图')),
  videoCount: countFiles(path.join(outDir, '04-演示录屏')),
  h5Index: fs.existsSync(path.join(h5Dir, 'index.html')),
  showcase: fs.existsSync(path.join(outDir, '07-成果展示.html')),
  atlasIndex: fs.existsSync(path.join(outDir, '08-设计图集', 'index.html')),
  atlasCount: countFiles(path.join(outDir, '08-设计图集')),
  dockerDoc: fs.existsSync(path.join(outDir, '09-源码下载与Docker运行.md')),
  teacherDoc: fs.existsSync(path.join(outDir, '10-老师电脑部署指南.md')),
  promptDoc: fs.existsSync(path.join(outDir, '11-提示词与设计模式.md')),
}

const rootReadme = `# 民生甄选 · 交付成果包

本目录由生成脚本 \`scripts/build-handover-package.mjs\` 按 PRD 34 §8 的冻结结构产出。
不要手工移动文件名；重新生成时，后端 6.x/7.x 的 01/02 文件与人工放入的 03/04 素材不会被覆盖。
下文的文件状态是生成时快照；01/02 由后端 6.x/7.x 持续刷新，以当前实际文件为准。

## 三分钟怎么看

1. **先看成果展示页（总入口）**：用浏览器直接打开 [07-成果展示.html](./07-成果展示.html)。
   它把九环节主线能力矩阵、页面图册入口、设计图集入口、压测关键数字和 4.3 真实状态汇总在一页，并链到本目录各处。
   生成时文件状态：${status.showcase ? '存在' : '缺失'}。
   注意：页内标了“待填”的位置**不是结论**，只是尚未回填的口子。
2. **看设计图集**：[08-设计图集/index.html](./08-设计图集/index.html)。目标是 UML 8 类各至少 1 张、另加 4 张核心链路时序图；
   **是否已齐以该页“覆盖情况”表为准**，未产出的项在该页如实留空，不以占位图顶替。
   生成时文件状态：${status.atlasIndex ? '存在' : '缺失'}，目录内 ${status.atlasCount} 个文件。
   每张图内每个节点与连线都带 \`data-source\` 指到真实文件行号；图是否有缺口，以该页“覆盖情况”表为准。
3. **再看可视化看板**：用浏览器直接打开 [01-可视化看板.html](./01-可视化看板.html)。
   生成时文件状态：${status.board}。
   注意：看板头部会标注数据来源与限制；若为本地桩数据（LOCAL_VERIFY_ONLY），它**不是** 7.x 全域压测结论。
4. **看压测报告**：[02-压测报告.md](./02-压测报告.md) 的“结论 / 限制 / 原始数据与 SQL 附录”。
   生成时文件状态：${status.report}；\`02-原始数据/\` 生成时有 ${status.rawCount} 个文件。
   **缩减规模（REDUCED SCOPE），非全域容量结论。** 7.x 三轮按缩减并发（4 / 6 / 8）与时长（60 / 90 / 120 秒）执行，
   PRD 的 20 分钟 / 170 req/s 剧本与 design D8 服务堆上限未执行；报告与看板的错误率、百分位不得外推为全域容量结论。
5. **核对需求与设计**：看 [05-需求与设计文档/](./05-需求与设计文档/) 中的 PRD 34 与 openspec change 四件套。
6. **要复现环境**：看 [06-启动包/README.md](./06-启动包/README.md)，按“环境与复现说明”执行启动、停止与种子命令。
7. **要用 Docker 重新跑一遍**：看 [09-源码下载与Docker运行.md](./09-源码下载与Docker运行.md)，按“下载源码 → 准备 .env → build/up → 等健康 → 灌种子 → 访问”执行。
   生成时文件状态：${status.dockerDoc ? '存在' : '缺失'}。该文档记录 2026-12-28 在提交 \`b61fd52\` 上的实测（9 个应用镜像由当前源码构建、12 个常驻容器 healthy、\`trade-month-init\` 退出 0、H5/网关/验证码接口 200）与未实测项；2026-12-29 增补 §12「注册演示」（演示实名通道替身 \`realname-demo\`，仅本地演示、非生产；常驻容器 12→13、healthcheck 12→13）与未复测项；
   内存限制见该文档第 5、10 节。
8. **要在老师电脑上下载源码并部署**：看 [10-老师电脑部署指南.md](./10-老师电脑部署指南.md)，按“装 Docker Desktop 与 Node.js → 下载源码 → 准备 .env.handover → up -d --build → 等健康 → 灌种子 → 访问 → 停止”执行。
   生成时文件状态：${status.teacherDoc ? '存在' : '缺失'}。该文档是给老师照着做的完整流程版（依据 2026-12-28 实测记录编写，含常见问题、已知限制与未实测项）。
9. **看提示词与设计模式**：看 [11-提示词与设计模式.md](./11-提示词与设计模式.md)，记录本项目 AI 协作用的提示词 / 规则（\`AGENTS.md\`、\`.agents/skills\`、\`openspec\` 规则、多 Bot 分工、产品内 aicore / assist 的提示词）与代码里真实用到的设计模式（端口与适配器、过滤器链、状态机、幂等、熔断限流、哈希链、工厂 / 构建器 / 注册表、Mapper / DAO、定时任务 + 租约），均带文件:行号出处。
   生成时文件状态：${status.promptDoc ? '存在' : '缺失'}（2026-12-29 静态核对，未人工评审）。
10. **补人工证据**：\`03-测试截图/\` 生成时有 ${status.screenshotCount} 个文件，\`04-演示录屏/\` 生成时有 ${status.videoCount} 个文件；
   未放入的，按未实测如实标注（PRD 34 design D8）。

## 目录与生成时状态

| 路径 | 内容 | 生成时状态 |
| --- | --- | --- |
| \`README.md\` | 本说明（三分钟怎么看） | 已生成 |
| \`01-可视化看板.html\` | 压测可视化看板（单文件 HTML） | ${status.board} |
| \`02-压测报告.md\` | 压测报告（含原始数据/SQL 附录引用） | ${status.report} |
| \`02-原始数据/\` | 压测原始数据（后端 6.x/7.x 维护） | ${status.rawCount} 个文件 |
| \`03-测试截图/\` | 关键路径测试截图（人工放入） | ${status.screenshotCount} 个文件 |
| \`04-演示录屏/\` | 演示录屏（人工放入） | ${status.videoCount} 个文件 |
| \`05-需求与设计文档/\` | PRD 34 + openspec change（proposal/design/tasks/specs） | 已刷新 |
| \`06-启动包/\` | 一键启动/停止/种子脚本、环境与复现说明、H5 静态站目录、容器演示 profile（\`docker-compose.demo.yml\`，仅演示、须显式 opt-in） | 脚本已生成；H5 ${status.h5Index ? '存在' : '占位（未构建）'} |
| \`07-成果展示.html\` | 成果展示总入口：九环节主线能力矩阵、页面图册入口、设计图集入口、压测关键数字、4.3 真实状态、限制披露 | ${status.showcase ? '存在' : '缺失'} |
| \`08-设计图集/\` | UML 设计图集（目标 8 类各至少 1 张 + 4 张核心链路时序图；实际覆盖以 \`index.html\` 的“覆盖情况”表为准）+ 离线可开的总入口 \`index.html\` | ${status.atlasIndex ? `已生成；目录内 ${status.atlasCount} 个文件` : '缺失'} |
| \`09-源码下载与Docker运行.md\` | 源码下载与 Docker 运行说明（构建/起栈/种子/访问步骤、常见问题、已知限制与未实测项） | ${status.dockerDoc ? '已生成（含实测记录）' : '缺失'} |
| \`10-老师电脑部署指南.md\` | 给老师的完整部署流程：从 GitHub 下载源码 → Docker 一键部署 → 灌种子 → 访问 → 停止（含实测记录、常见问题与未实测项） | ${status.teacherDoc ? '已生成（含实测记录）' : '缺失'} |
| \`11-提示词与设计模式.md\` | 提示词（AI 协作规则 + 产品内 prompt）与代码里真实用到的设计模式（含文件:行号与未核实项） | ${status.promptDoc ? '已生成（静态核对，未人工评审）' : '缺失'} |

## 怎么重新生成

在仓库根目录执行：

\`\`\`bash
node scripts/build-handover-package.mjs
\`\`\`

该命令可重复运行且幂等：\`01-可视化看板.html\`、\`02-压测报告.md\` 已存在时不会覆盖；
\`03-测试截图/\`、\`04-演示录屏/\` 已有素材不会删除；\`05/\` 与 \`06/\` 的脚本/说明会从源刷新。

\`07-成果展示.html\` 是手写页面，本命令**不生成也不覆盖**它；页面内标“待填”的口子由人工回填。
\`08-设计图集/\` 由下面这条命令从 \`docs/diagrams/\` 重新生成（会覆盖该目录内的副本与 \`index.html\`）：

\`\`\`bash
node scripts/build-diagram-atlas.mjs          # 缺图时以非 0 退出，方便判断图集是否已齐
node scripts/build-diagram-atlas.mjs --check  # 只校验不写盘
\`\`\`

改图请改 \`docs/diagrams/\` 下的源文件，不要直接改 \`08-设计图集/\` 里的副本。

## 启动包怎么用（摘要）

\`\`\`bash
export MYSQL_PWD='<本机 MySQL root 口令>'
node "成果/06-启动包/start-demo.mjs"
node "成果/06-启动包/seed-demo.mjs" --verify
node "成果/06-启动包/stop-demo.mjs"
\`\`\`

完整说明见 [06-启动包/README.md](./06-启动包/README.md)。口令、密钥、JWT 令牌不进本包；
口令只从环境变量继承，运行期令牌只写入已被忽略的 \`.tmp/handover-launch/\`。

## 已知边界与未实测项（如实标注）

- H5 静态站已落地 **单文件产物** \`h5/index.html\`（**2026-12-29 重建：584,320 字节、SHA-256 \`c6f6c2db…61ce\`**，含登录页「注册」入口；旧记录 577,772 字节 / \`0ee9b5fc…3998\` 为早期产物，已过时），在 Chrome **默认安全策略**下以 \`file://\` 打开可渲染首屏（未使用 \`--allow-file-access-from-files\`、\`--disable-web-security\`、\`--user-data-dir\` 等任何放宽或隔离参数）。**断网双击离线验证的证据对应早期产物，2026-12-29 重建的新单文件未重跑该离线验证。**
  3.1 / 3.2 / 3.3 已按 PRD §6.1「AC-04 口径澄清」（用户 2026-12-18 19:14 选 A）验收通过，证据见 \`docs/qa/prd34-3.2-offline-20261218b/\` 与 \`03-测试截图/README.md\`。
  仍待办的是 P0 \`fix-miniprogram-uni-runtime\` 的 8.1：须由验收官在最新实例（ACC/PROD 重建后）上复跑四条路径，它与本包 3.x 不是同一件事。
- **缩减规模（REDUCED SCOPE），非全域容量结论**：7.x 三轮只按缩减并发（4 / 6 / 8）与时长（60 / 90 / 120 秒）执行，
  PRD 的 20 分钟 / 170 req/s 剧本与 design D8 服务堆上限未执行；看板与报告里的错误率、百分位与 TPS 不得外推为全域容量结论，
  也不宣称已达 D8 内存预算（gateway/ACC/CRED 实测堆约 4GB，其余服务未 attach）。
- **容器包（\`infra/docker-compose.handover.yml\` + 9 份应用 Dockerfile）：2026-12-28 已用当前源码（提交 \`b61fd52\`）实测构建与起栈。**
  9 个应用镜像由当前源码构建（7 个 Java/Maven + 2 个 Python）；\`docker compose config\` 现为 14 个服务（13 个常驻 + 一次性 \`trade-month-init\`）/ 13 个 healthcheck（2026-12-29 新增演示实名通道替身 \`realname-demo\`，仅本地演示、非生产，用于注册演示；13 个常驻容器一起起栈全量 healthy 未复测）；
  子集 6 容器与全栈 12 容器均观察到 healthy、\`trade-month-init\` 退出 0；H5 5173、网关 8081 \`/gateway/health\`、ACC 验证码接口/校验/登录实测 200，种子 apply/verify 退出 0。
  全栈起栈后宿主可用内存跌到 1.71–1.88 GiB（本机另有其他程序占用），按资源纪律 \`down\`；未在内存达标前提下维持全栈运行，也未逐页走查全部业务链路。
  步骤、内存记录与未实测项见 [09-源码下载与Docker运行.md](./09-源码下载与Docker运行.md)。
  \`06-启动包/\` 的启动脚本走的是本机 Maven 产物 + npm，不是容器，两者不可互相代替。
- **真机与微信小程序：文件齐备、未实测**。真机五项（软键盘、地图层级、tabBar、安全区、BUG-018）无真机环境未验证；
  「微信开发者工具通过 ≠ 真机通过」。
- **断网零安装（3.2）：按 PRD §6.1 口径 A 通过**。单文件产物在默认安全策略下断网双击可渲染首屏、无 404、无白屏；五条判据（静态资源无失败且 404=0 ／ 无被拒预检 ／ 无 CORS 失败 ／ 无未捕获运行时异常 ／ 错误态与重试入口可见）经验收官独立复核成立。
  断网时 8 条业务与预检请求失败属预期，不计缺陷；证据 \`docs/qa/prd34-3.2-offline-20261218b/\`（含完整 Chrome 启动参数与「等价验证、非人工双击、非物理断网」声明）。
- **H5 成品页与八主线串行验收：未完成**。八主线里订单/托管/配送/钱包流水需运行期流程产生，种子脚本不伪造。
- 7.x 全域压测结论、干净 clone 重建（9.3）、
  9.4 未实测项标注、9.5 脱敏检查均待相应任务完成后收口；当前不把它们写成已通过。
- 启动脚本的健康检查只证明进程/端口和服务探活可用，不等于所有业务链路已验收。

## 脱敏与口令

- 本包不写入数据库口令、密钥、令牌与真实用户手机号；演示号码是 1380000xxxx 演示号段的测试号，仅用于演示 profile 与种子数据。
- 固定演示码与演示号码只写在 \`06-启动包/docker-compose.demo.yml\`（文件内标注“仅演示”）；
  仅在显式叠加该文件时生效，基础编排 \`infra/docker-compose.handover.yml\` 保持 \`DEMO_LOGIN_ENABLED=false\`
  与空口令/空号码默认值。本 README 不复述固定演示码，也不得使用真实手机号或生产口令。
- 种子数据由仓库 \`scripts/seed-demo-data.mjs\` 生成，仅限本地演示；本包只提供调用封装，不复制其内容。
`

fs.writeFileSync(path.join(outDir, 'README.md'), rootReadme, 'utf8')
console.log('[build] 已重建 成果/README.md。')

console.log('\n[build] 成果目录当前结构：')
function printTree(dir, prefix = '') {
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
  entries.forEach((entry, index) => {
    const last = index === entries.length - 1
    const full = path.join(dir, entry.name)
    console.log(`${prefix}${last ? '└─ ' : '├─ '}${entry.name}${entry.isDirectory() ? '/' : ''}`)
    if (entry.isDirectory()) printTree(full, `${prefix}${last ? '   ' : '│  '}`)
  })
}
printTree(outDir)
