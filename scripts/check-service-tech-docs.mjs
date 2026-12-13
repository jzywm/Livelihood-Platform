#!/usr/bin/env node
/**
 * 服务技术文档一致性门禁 —— 按 docs/技术文档索引.md 的登记表，对「已交付」服务校验
 * services/<svc>/docs/tech.md 的存在性 / 章节齐备 / 裁剪声明 / 自检命令 / operation 路径引用；
 * 类型为 lib 的依赖库（_common）改校五节机制；未交付项只统计不判红。
 *
 * 为什么需要它
 *   openspec/changes/add-service-tech-docs 要让 9 个可部署服务 + _common 的技术文档做到
 *   「同一副骨架、跨服务可逐章对照」。骨架靠作者自觉守不住：少一个标题、空标题占位、附录里写一条
 *   不存在的脚本、正文引用一个契约里根本没有的 operation —— 读者当场都不会发现，下一次照文档去
 *   联调 / 排障就会炸，而且没人说得清是文档错还是实现错。本脚本把 design D7 的四类检查做成机械检查，
 *   让「文档可信」可被一条命令验证（spec「技术文档一致性门禁按登记表判红」）。
 *   判红范围由登记表决定（design D5）：只对「已交付」行判红，写作期内未交付项不阻断提交（D8）。
 *
 * 口径（唯一依据：design.md D2 / D3 / D5 / D6 / D7 / D10 / D11）
 *   - 登记表：docs/技术文档索引.md 的一张表，按**列名**定位「服务码 / 类型 / 文档路径 / 状态」四列，
 *     列序变化不影响解析；状态单元格含「已交付」的进入校验，其余（含空值）只计入未交付统计。
 *     索引文档不存在、表头缺必需列、数据行为 0 一律按环境错误 exit 2 —— 不允许静默通过（D7）。
 *   - 章节名：14 章 + 附录，常量集中在下方 CHAPTERS / APPENDIX 一处。
 *     **章节名唯一来源：docs/standards/14-服务技术文档规范.md**（D11）。
 *     改章节名必须同批改这里的常量，否则门禁会在无人察觉的情况下变成假绿。
 *   - 章节识别（D2）：扫描 H2 行，去掉编号前缀（`## 7. 接口契约` → `接口契约`）后做精确 / 后缀匹配，
 *     不按 H2 出现顺序识别（作者插一节就整体错位，误报率高）。附录额外接受以「附录」开头的标题
 *     （如「附录 A 术语与自检」「附录：自检命令」），因为附录标题习惯带字母与副题。
 *   - 章节顺序（spec「章节顺序固定」）：把**命中的规范章节**（14 章 + 附录）按标题行号排出文档里的
 *     实际先后，再映射成它们在 14 号规范 §二 中的下标，要求下标严格单调递增。夹带的额外 H2 小节不在
 *     这个序列里（不参与也不打断判定）；缺章不在这里报，由存在性断言按缺章名报红。**不按「第 N 个
 *     H2 = 第 N 章」一一对应**——那是 design D2 明确否决的脆弱实现（作者插一节就整体错位）。
 *   - 每章非空（D3 + 14 号规范 §四）：该章正文（不含 `###` 及更深的小节标题）至少有一行非空白内容，
 *     或正文含「裁剪说明」标记（`> 裁剪说明：…`）。只有标题、只有小节标题、整章只剩「本章不适用」/
 *     「暂无」这类占位词，一律按空章判红；章节被裁剪也必须保留标题。
 *   - 自检命令（D10）：附录内「自检命令」小节引用的 scripts/<name>.mjs 必须真实存在。
 *   - 路径引用（D6）：抽取「方法 + 空白 + /服务/路径」连写形式；忽略 `?` 之后的 query 与 `#` 之后的锚点；
 *     `{xxx}` 归一为 `{}`，忽略大小写 / 末尾斜杠 / 重复斜杠；服务前缀 = 路径第一段，
 *     只认该服务 services/<svc>/docs/openapi.yaml 的**顶层** paths 块（`x-external-interfaces` 里的不算）。
 *     **每个已交付的进程型服务都会无条件解析一次自身契约**，即使本文零引用 —— 惰性解析会让
 *     「契约缺失」「paths: {}」在文档零引用时完全不被发现（门禁假绿）；确实零引用时显式打印
 *     `SKIP 路径引用：本文无 METHOD /path 引用`，不静默跳过。
 *   - E-/P-/C- 编号**不在这里查**：check-doc-consistency.mjs 第 ④ 条已扫全仓 .md（D6），
 *     重复实现只会产生两套解析口径，未来必然分叉。
 *   - lib 类型（_common）：不套 14 章骨架、不做路径引用校验（依赖库没有 openapi.yaml），
 *     但**同样校验 H1 含服务码**（_common 不能因为走 lib 分支就跳过身份校验）；只校五节机制
 *     （信封 / 幂等 / ID / 分片 / 缓存），节名以 14 号规范 §3.4 为准，五节顺序须按该节表格单调递增
 *     （违序报「机制节顺序」）。
 *
 * 已知盲区（明确登记，不静默漏检）
 *   - 方法与路径分列两列（`| GET | /acc/me |`）的表格**不抽取**；`GET:` / `method=GET` 这类非连写形式
 *     也**不抽取**。这类文档即使含接口引用，也会被算成 0 条引用；要纳入校验必须改写成同一格连写。
 *   - 章节标题后附说明（`## 3. 架构总览（分层视图）`）不被匹配：D2 只认「去编号后的精确 / 后缀匹配」，
 *     章节名后必须立即结束。顺序断言同样只看**命中的规范章节**：额外 H2 小节被忽略、不参与序列，
 *     所以「多插一节」不会误报，但「把整章挪到别处」必被顺序断言抓到（spec「章节顺序固定」）。
 *   - 契约侧只支持块式 YAML：`paths: {}` / `paths: []` 这类非块式写法显式报错（exit 2），
 *     不静默解析成 0 个 operation（静默少解析 = 门禁假绿，比报错更糟）。
 *   - 附录里的「术语」小节不在本门禁的检查项内：14 号规范 §二 / §七 要求附录含「术语」与「自检命令」，
 *     但 design D7 与 tasks 1.3 只把「自检命令」列为机器检查项（「术语」属内容质量，D10 交评审），故不判红。
 *   - 只做结构、存在性、可解析性这类可机验判断（D10），不设字数阈值、不评判内容质量。
 *
 * 零第三方依赖：只用 node 内置 fs / path / process；不引 YAML 库 —— 契约侧只取「顶层 paths → path 键 →
 * method 键」这一层，缩进扫描足够。块式 YAML 的解析思路与 check-contract-drift.mjs /
 * check-doc-operation-refs.mjs 同口径（先抹掉 description/summary 的块标量正文，再按缩进扫）。
 * 只读：不写任何文件，不改任何文档。
 *
 * 用法:node scripts/check-service-tech-docs.mjs [--json] [--report] [--root <dir>] [--verbose]
 *   --json       机器可读输出（{problems:[{file,line,kind,detail}]}），只输出 JSON
 *   --report     只报告不阻断：照常打印差异，把「有差异」的 exit 1 软化为 0；用法 / 环境错误仍 exit 2
 *   --root <dir> 仓库根，默认 process.cwd()；所有路径都相对它解析（便于对夹具目录自测）
 *   --verbose    打印每个服务实际匹配到的章节（标题行号 + 原文），便于人工核对
 *   --help       打印本说明
 * 退出码:0 通过（可含 SKIP；未交付项不判红）/ 1 有差异 / 2 用法或环境错误
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

// ── 章节名常量（唯一来源：docs/standards/14-服务技术文档规范.md；改章节名必须同批改这里）──────
/**
 * 14 个进程型章节，顺序与 design D2 / 14 号规范 §二 逐字一致。
 * 识别按**章名**（去编号后缀匹配，不按 H2 位置）；这里声明顺序不是给人看的，⑤-2 的单调断言
 * 用本章名的下标序列校验相对顺序（夹带的额外 H2 小节不入列、不打断）。
 */
const CHAPTERS = [
  '文档元信息',
  '服务定位与边界',
  '架构总览',
  '代码结构与分层',
  '领域模型',
  '关键链路',
  '接口契约',
  '数据与存储',
  '横切机制',
  '非功能与容量',
  '配置与部署',
  '可观测与运维',
  '测试与验收',
  '技术债与演进',
]
/** 附录（术语与自检），第 15 个必需标题。 */
const APPENDIX = '附录'
/** 章节名与**章节顺序**的唯一来源（D11 / 14 号规范 §二）；顺序断言据此换算下标。 */
const ORDER_SOURCE = 'docs/standards/14-服务技术文档规范.md'
/**
 * 依赖库（类型 lib）的五节机制，只校这五节，不套 14 章骨架。
 * 14 号规范 §3.4 的节名全称是「信封 / 幂等 / ID 生成 / 分片路由 / 缓存（Redis 机制）」；
 * 这里取核心词做包含匹配，标题写全称或短名都能命中（`## 3. ID 生成`、`## 4. 分片路由` 均可）。
 */
const LIB_SECTIONS = ['信封', '幂等', 'ID', '分片', '缓存']

/** 登记表（判红范围的唯一来源）。 */
const INDEX_DOC = 'docs/技术文档索引.md'
/** 服务根目录与文档约定位置（design D1）。 */
const SERVICES_DIR = 'services'
const TECH_DOC = 'docs/tech.md'
const OPENAPI_NAME = 'openapi.yaml'
/** 登记表状态：含此标记的行进入校验，其余只计入未交付统计。 */
const DELIVERED = '已交付'
/** 类型列含此标记即按依赖库规则校验。 */
const TYPE_LIB = 'lib'
/** 裁剪标记（D3）与附录自检小节标记（D10）。 */
const CROP_MARK = '裁剪说明'
/**
 * 占位词：整章正文只剩这些词时按「空章」判红。
 * 出处：14 号规范 §四「『本章不适用』『暂无』不算内容，一句话充当内容即视为空章」；
 * spec「骨架按服务类型裁剪且裁剪必须显式声明 → 空标题占位被拒」。
 * 只认「整章正文就是占位词」这一种形态，正文里出现这些词不算。
 */
const EMPTY_PLACEHOLDERS = ['本章不适用', '不适用', '本章无内容', '无内容', '暂无', 'n/a']
const SELF_CHECK_MARK = '自检命令'
/** 契约侧 HTTP method 集合（OpenAPI 3.0 Path Item 字段），统一小写。 */
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']
const METHOD_SET = new Set(METHODS)
/**
 * 路径引用抽取正则：方法 + 空白 + /路径（方法名前后只要求词边界）。
 * 路径字符集 = 除「空白 / 反引号 / 引号 / 竖线与尖括号 / 方括号圆括号 / 中文标点 / 箭头 / *」以外的一切；
 * `{` `}` 必须允许（模板段 `{itemId}` 是路径的一部分）。
 */
const REF_RE = new RegExp(
  '\\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE)\\s+(/[^\\s`"\'|()<>[\\]（）【】「」『』，。；：、→*]*)',
  'gi',
)
/** 附录自检小节里引用的仓库内脚本（`scripts/<name>.mjs`，容忍 Windows 反斜杠）。 */
const SCRIPT_REF_RE = /scripts[\\/][A-Za-z0-9._\-/]+\.mjs/g
/** 登记表必需列：按列名定位，列序变化不影响解析。 */
const REQUIRED_COLUMNS = [
  { key: 'code', label: '服务码' },
  { key: 'type', label: '类型' },
  { key: 'docPath', label: '文档路径' },
  { key: 'status', label: '状态' },
]
const USAGE = [
  '用法:node scripts/check-service-tech-docs.mjs [--json] [--report] [--root <dir>] [--verbose]',
  '  --json       机器可读输出({problems:[{file,line,kind,detail}]}),只输出 JSON',
  '  --report     只报告不阻断(差异仍打印,退出码 0;用法/环境错误仍 exit 2)',
  '  --root <dir> 仓库根,默认 process.cwd()',
  '  --verbose    打印每个服务实际匹配到的章节(标题行号 + 原文)',
  '  --help       打印本说明',
  '口径:判红范围 = ' + INDEX_DOC + ' 中状态为「已交付」的行;14 章 + 附录按去编号后缀匹配;',
  '      14 章 + 附录的相对顺序须按 ' + ORDER_SOURCE + ' §二 单调递增(允许夹带额外 H2 小节);',
  '      每章非空或含「裁剪说明」;附录「自检命令」引用的 scripts/*.mjs 必须存在;',
  '      `METHOD /服务/路径` 须能在该服务 ' + OPENAPI_NAME + ' 顶层 paths 中解析;',
  '      类型为 ' + TYPE_LIB + ' 的服务改校五节机制(信封 / 幂等 / ID / 分片 / 缓存)。',
  '退出码:0 通过(可含 SKIP) / 1 有差异 / 2 用法或环境错误',
].join('\n')

/**
 * 用法 / 环境错误：参数不对、--root 或索引文档不存在、登记表不可解析、契约 paths 非块式。
 * 一律 exit 2 —— 检查本身没跑成，不能给出「通过」的结论（D7：不允许静默通过）。
 */
class FatalError extends Error {}

// ── 通用工具 ─────────────────────────────────────────────────────────────────
/** 读文本：统一换行、去 BOM（与既有脚本一致）。 */
function readText(abs) {
  const t = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t
}
/** 行首缩进宽度（tab 按 2 空格计，与既有 YAML 扫描脚本同口径）。 */
const indentWidth = (line) => {
  let n = 0
  while (n < line.length && (line[n] === ' ' || line[n] === '\t')) n += line[n] === '\t' ? 2 : 1
  return n
}

// ── 契约侧：块式 YAML 的顶层 paths → <METHOD> <path> 键集合 ───────────────────
/** 块标量起始行：`description: |` / `summary: >-` / `- |2` 等（值以 | 或 > 结尾）。 */
const BLOCK_SCALAR_RE = /(?:^|[:\s])[|>][+-]?\d*$/

/**
 * 把块标量（description/summary 里的多行正文）内容行抹成空行，行号与缩进结构不变。
 * 目的：正文里可能出现缩进更深的 `/acc/auth/login`、`get:` 等文本，不抹掉会被缩进扫描当成
 * path / method。抹成空行而不是删除，保证报错行号仍对得上原文件。
 */
export function blankBlockScalarBodies(lines) {
  const out = []
  let bodyIndent = -1
  for (const raw of lines) {
    if (bodyIndent >= 0) {
      if (raw.trim() === '') {
        out.push('')
        continue
      }
      if (indentWidth(raw) > bodyIndent) {
        out.push('')
        continue
      }
      bodyIndent = -1
    }
    out.push(raw)
    const trimmed = raw.trim()
    // 注释行不是标量头（避免 `# foo: |` 这种注释把后面正文全抹掉）
    if (trimmed !== '' && !trimmed.startsWith('#') && BLOCK_SCALAR_RE.test(trimmed)) {
      bodyIndent = indentWidth(raw)
    }
  }
  return out
}

/**
 * 归一化路径 —— 文档引用与契约 paths 走**同一函数**，保证口径同源。
 * ① 去掉 query 串与锚点；② `{xxx}` → `{}`（模板参数名不参与比对）；
 * ③ 折叠重复斜杠；④ 去掉末尾斜杠；⑤ 统一小写。
 * @param {string} raw
 * @returns {string}
 */
export function normalizePath(raw) {
  let p = String(raw).trim()
  const cut = p.search(/[?#]/)
  if (cut >= 0) p = p.slice(0, cut)
  p = p.replace(/\{[^/{}]*\}/g, '{}')
  p = p.replace(/\/{2,}/g, '/')
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1)
  return p.toLowerCase()
}

/** 比对键：`<METHOD> <归一化 path>`，method 大写、path 小写。 */
export function opKey(method, rawPath) {
  return String(method).toUpperCase() + ' ' + normalizePath(rawPath)
}

/**
 * 抽取一行文本里的全部 `METHOD /路径` 引用（行内同一 (method, 原始路径) 只保留一次）。
 * @returns {Array<{method:string, raw:string}>}
 */
export function extractRefs(line) {
  const out = []
  const seen = new Set()
  REF_RE.lastIndex = 0
  let m
  while ((m = REF_RE.exec(line)) !== null) {
    const method = m[1].toUpperCase()
    // 收尾标点再削一刀：正则已排除大部分，这里兜住 `GET /acc/me.` 这类行尾句号
    const raw = m[2].replace(/[.,;:!?]+$/, '')
    if (raw.length <= 1) continue
    const key = method + ' ' + raw
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ method, raw })
  }
  return out
}

/**
 * 解析一份块式 openapi.yaml 的顶层 paths → operation 键集合。
 * 只认这一层结构：顶层 `paths:` → 缩进 pathIndent 的 `/xxx:` → path item 首个子键缩进处的
 * HTTP method 键。其余键（parameters/summary/servers/$ref/x-*）跳过；`x-external-interfaces`
 * 里的条目不会被当成 path（它不在顶层 paths 块内）。
 * @param {string} text 契约原文
 * @param {string} rel 仓库相对路径（只用于报错定位）
 * @returns {Set<string>} 归一化后的 `<METHOD> <path>` 键集合
 */
export function parseContractKeys(text, rel) {
  const lines = blankBlockScalarBodies(text.split('\n'))
  const keys = new Set()
  let inPaths = false
  let pathIndent = -1
  let childIndent = -1
  let currentPath = null

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const trimmed = raw.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const indent = indentWidth(raw)

    if (!inPaths) {
      // 顶层 `paths:` 必须换行接块，否则不猜（见文件头「已知盲区」）
      if (/^paths\s*:/.test(raw)) {
        if (/^paths\s*:\s*(?:#.*)?$/.test(raw)) {
          inPaths = true
          continue
        }
        throw new FatalError(
          'paths 不是块式写法(只支持 "paths:" 换行后缩进的块式 YAML):' +
            rel + ' 第 ' + (i + 1) + ' 行:' + trimmed,
        )
      }
      continue
    }
    // 顶层出现下一个键 = paths 块结束
    if (indent === 0) break
    if (pathIndent < 0) pathIndent = indent

    if (indent === pathIndent) {
      // path 键：`/acc/captcha:` 或 `"/acc/captcha":`（可带行尾注释）
      const keyMatch = trimmed.match(/^(?:"([^"]+)"|'([^']+)'|(\S[^:]*?))\s*:\s*(?:#.*)?$/)
      const key = keyMatch ? (keyMatch[1] ?? keyMatch[2] ?? keyMatch[3].trim()) : null
      if (key && key.startsWith('/')) {
        currentPath = key
        childIndent = -1
      }
      continue
    }
    if (currentPath === null) continue
    if (childIndent < 0) childIndent = indent
    if (indent === childIndent) {
      const methodMatch = trimmed.match(/^([A-Za-z]+)\s*:\s*(?:#.*)?$/)
      if (methodMatch && METHOD_SET.has(methodMatch[1].toLowerCase())) {
        keys.add(opKey(methodMatch[1], currentPath))
      }
      // parameters / $ref / servers / summary：不是 operation，忽略
    }
  }

  if (!inPaths) {
    throw new FatalError('未找到顶层 paths: 块(不是合法 OpenAPI 结构,或文件为空):' + rel)
  }
  if (keys.size === 0) {
    // 空 paths 块同样是「无法比对」：不能拿 0 个 operation 去判所有引用缺失（假红），也不能放过（假绿）
    throw new FatalError('顶层 paths: 块内没有任何 path + method 组合(空契约不能作为比对来源):' + rel)
  }
  return keys
}

// ── 登记表：按列名定位，列序无关 ──────────────────────────────────────────────
/** 拆一行 markdown 表格（首尾竖线可省）。非表格行返回 null。 */
function splitTableRow(line) {
  let t = line.trim()
  if (!t.startsWith('|')) return null
  t = t.slice(1)
  if (t.endsWith('|')) t = t.slice(0, -1)
  return t.split('|').map((cell) => cell.trim())
}
/** 单元格去 markdown 装饰（加粗 / 反引号）并压缩空白。 */
const cleanCell = (cell) => String(cell).replace(/[`*]/g, '').replace(/\s+/g, ' ').trim()
/** 表格分隔行（`| --- | :---: |`）。 */
const isSeparatorRow = (cells) =>
  cells.length > 0 && cells.every((cell) => /^:?-{1,}:?$/.test(cleanCell(cell).replace(/\s/g, '')))

/** 按列名定位四列；缺任一列返回 null。 */
function locateColumns(cells) {
  const index = {}
  for (const { key, label } of REQUIRED_COLUMNS) {
    let found = -1
    for (let i = 0; i < cells.length; i += 1) {
      if (cleanCell(cells[i]) === label) {
        found = i
        break
      }
    }
    if (found < 0) {
      for (let i = 0; i < cells.length; i += 1) {
        if (cleanCell(cells[i]).includes(label)) {
          found = i
          break
        }
      }
    }
    if (found < 0) return null
    index[key] = found
  }
  return index
}

/**
 * 解析 docs/技术文档索引.md 的登记表。
 * 列序无关（按列名定位）；表头缺必需列或整份文档没有表 → FatalError（exit 2）。
 * @returns {{headerLine:number, headerCells:string[], rows:Array<{line:number,code:string,type:string,docPath:string,status:string}>}}
 */
export function parseIndexDocument(text, rel = INDEX_DOC) {
  const lines = text.split('\n')
  let headerIndex = -1
  let columns = null
  let firstCells = null
  let firstLine = 0
  for (let i = 0; i < lines.length; i += 1) {
    const cells = splitTableRow(lines[i])
    if (!cells) continue
    if (firstCells === null) {
      firstCells = cells
      firstLine = i + 1
    }
    const located = locateColumns(cells)
    if (located) {
      headerIndex = i
      columns = located
      break
    }
  }
  if (headerIndex < 0) {
    const actual = firstCells ? firstCells.map(cleanCell).join(' / ') : '(没有任何表格行)'
    throw new FatalError(
      '登记表表头缺少必需列(需要 服务码 / 类型 / 文档路径 / 状态;实际第 ' +
        firstLine + ' 行表头:' + actual + '):' + rel,
    )
  }
  const rows = []
  for (let i = headerIndex + 1; i < lines.length; i += 1) {
    const cells = splitTableRow(lines[i])
    if (!cells) break
    if (isSeparatorRow(cells)) continue
    const cellOf = (key) => cleanCell(cells[columns[key]] ?? '')
    rows.push({
      line: i + 1,
      code: cellOf('code'),
      type: cellOf('type'),
      docPath: cellOf('docPath'),
      status: cellOf('status'),
    })
  }
  return { headerLine: headerIndex + 1, headerCells: splitTableRow(lines[headerIndex]), rows }
}

// ── 文档骨架：H2 扫描与章节匹配 ───────────────────────────────────────────────
/**
 * 去掉标题的编号前缀与 markdown 行尾井号，得到可匹配的章节名：
 * `## 7. 接口契约` → `接口契约`；`## 第七章 接口契约` → `接口契约`；`## 7 接口契约` 保持原样（后缀匹配兜住）。
 */
export function stripNumbering(text) {
  let t = String(text).trim()
  t = t.replace(/\s+#+\s*$/, '').trim()
  // 7. / 7、 / 7) / （7） 这类编号前缀
  t = t.replace(/^[（(]?\s*[0-9０-９一二三四五六七八九十百零]{1,3}\s*[）)]?\s*[.、．,，:：)）]\s*/, '')
  // 第七章 / 第 7 章
  t = t.replace(/^第\s*[0-9０-９一二三四五六七八九十百零]{1,3}\s*[章节篇部]\s*[.、．,，:：]?\s*/, '')
  // 4 代码结构与分层（编号后只有空白、无标点）
  t = t.replace(/^[0-9０-９]{1,3}\s+/, '')
  return t.trim()
}

/** 扫描 H2 行（严格两个井号，`###` 不算），返回 [{line,raw,text}]（line 从 1 起）。 */
export function scanH2(lines) {
  const out = []
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^##(?!#)\s+(.*)$/.exec(lines[i])
    if (m) out.push({ line: i + 1, raw: lines[i].trim(), text: m[1].trim() })
  }
  return out
}

/** 精确匹配（去编号后相等）；mode='contains' 供 lib 机制节使用（节名可能被扩写）。 */
function findSection(headings, name, used, mode = 'suffix') {
  for (const heading of headings) {
    if (used.has(heading.line)) continue
    const normalized = stripNumbering(heading.text)
    if (mode === 'contains') {
      if (normalized.toLowerCase().includes(name.toLowerCase())) return heading
    } else if (normalized === name) {
      return heading
    }
  }
  if (mode === 'contains') return null
  for (const heading of headings) {
    if (used.has(heading.line)) continue
    if (stripNumbering(heading.text).endsWith(name)) return heading
  }
  return null
}

/** 附录：去编号后等于 / 后缀 / 以「附录」开头（附录标题习惯带字母与副题）。 */
function findAppendix(headings, used) {
  for (const heading of headings) {
    if (used.has(heading.line)) continue
    const normalized = stripNumbering(heading.text)
    if (normalized === APPENDIX || normalized.endsWith(APPENDIX) || normalized.startsWith(APPENDIX)) {
      return heading
    }
  }
  return null
}

/** 规范顺序下标：14 章取 CHAPTERS 下标，附录排最后（= CHAPTERS.length，与 §二 表格末行一致）。 */
function canonicalIndex(name) {
  return name === APPENDIX ? CHAPTERS.length : CHAPTERS.indexOf(name)
}

/**
 * 顺序单调性判定（§二 的 14 章 + 附录，以及 §3.4 的 lib 五节共用这一套算法）。
 *
 * 输入是**按章名匹配**得到的命中列表，不是「第 N 个 H2 = 第 N 章」的位置一一对应：
 * ① 先按标题行号排出这些章节在文档里的实际先后；
 * ② 再把每个命中换成它在规范里的下标，要求下标序列严格单调递增。
 * 夹带的额外 H2 小节不在列表里，既不参与也不打断判定；缺失章节也不在这里报（存在性断言已按
 * 缺章名报红），所以只比较实际命中的那几章——文档缺章时不会顺带刷出一串顺序误报。
 * @param {Array<{name:string, line:number}>} hits 命中列表（line = 标题行号，从 1 起）
 * @param {(name:string)=>number} indexOf 规范顺序下标
 * @param {string} label 报错措辞里的对象名（「章节」/「机制节」）
 * @param {string} source 规范出处（文件 + 小节）
 * @returns {Array<{name:string, line:number, detail:string}>} 每处错位一条
 */
function findOrderViolationsCore(hits, indexOf, label, source) {
  const ordered = [...hits].sort((a, b) => a.line - b.line)
  const violations = []
  let prev = null
  for (const hit of ordered) {
    const index = indexOf(hit.name)
    if (index < 0) continue
    if (prev !== null && index < prev.index) {
      violations.push({
        name: hit.name,
        line: hit.line,
        detail:
          label + '顺序错乱:规范顺序中「' + hit.name + '」在「' + prev.name + '」之前,实际却出现在其后(' +
          '「' + hit.name + '」第 ' + hit.line + ' 行、「' + prev.name + '」第 ' + prev.line +
          ' 行);顺序见 ' + source,
      })
      // 以错位章为新基准继续往后比：一处挪章只报一条，不连锁把它后面的每章都算成错位
      prev = { name: hit.name, line: hit.line, index }
      continue
    }
    prev = { name: hit.name, line: hit.line, index }
  }
  return violations
}

/**
 * 14 章 + 附录的顺序判定（spec「章节顺序固定」；design D2 允许按「匹配到的章节序列」判顺序）。
 * @param {Array<{name:string, line:number}>} hits
 */
export function findOrderViolations(hits) {
  return findOrderViolationsCore(
    hits,
    (name) => canonicalIndex(name),
    '章节',
    ORDER_SOURCE + ' §二',
  )
}

/**
 * lib 五节的顺序判定（14 号规范 §3.4：五节齐全且**顺序固定**）。
 * 只判命中项的相对先后：缺节由存在性断言报，不在这里重复报。
 * @param {Array<{name:string, line:number}>} hits
 */
export function findLibOrderViolations(hits) {
  return findOrderViolationsCore(
    hits,
    (name) => LIB_SECTIONS.indexOf(name),
    '机制节',
    ORDER_SOURCE + ' §3.4',
  )
}

/** 某 H2 的正文（到下一个 H2 之前；不含标题行本身）。 */
function sectionLines(lines, headings, heading) {
  const index = headings.indexOf(heading)
  const start = heading.line // 1 基行号 == 正文首行的 0 基下标
  const end = index >= 0 && index + 1 < headings.length ? headings[index + 1].line - 1 : lines.length
  return lines.slice(start, Math.min(end, lines.length))
}

/**
 * 在附录正文里定位「自检命令」小节：优先 H3~H6 标题含该词；附录标题本身含该词则整段附录算。
 * @returns {{start:number,end:number}|null} 相对附录正文的下标区间
 */
export function findSelfCheckSpan(appendixLines, headingHasMark) {
  if (headingHasMark) return { start: 0, end: appendixLines.length }
  for (let i = 0; i < appendixLines.length; i += 1) {
    const m = /^(#{3,6})\s+(.*)$/.exec(appendixLines[i])
    if (!m || !m[2].includes(SELF_CHECK_MARK)) continue
    const level = m[1].length
    let end = appendixLines.length
    for (let j = i + 1; j < appendixLines.length; j += 1) {
      const next = /^(#{1,6})\s+/.exec(appendixLines[j])
      if (next && next[1].length <= level) {
        end = j
        break
      }
    }
    return { start: i, end }
  }
  return null
}

/** 抽一行里的 `scripts/<name>.mjs`（去重由调用方负责）。 */
export function extractScriptRefs(line) {
  const out = []
  SCRIPT_REF_RE.lastIndex = 0
  let m
  while ((m = SCRIPT_REF_RE.exec(line)) !== null) out.push(m[0].replace(/\\/g, '/'))
  return out
}

/** 比对用：去掉 markdown 强调符、引用 / 列表前缀与标点空白，便于识别「整章只有占位词」。 */
function plainText(line) {
  return line
    .replace(/^\s*(?:>|[-*+]|\d+[.)])\s*/, '')
    .replace(/[`*_~]/g, '')
    .replace(/[。．.，,；;：:！!？?、\s]/g, '')
    .toLowerCase()
}

/** 整章正文是否只是占位词（「本章不适用」「暂无」等，14 号规范 §四）。 */
export function isPlaceholderOnly(proseLines) {
  const text = plainText(proseLines.join(' '))
  if (text === '') return false
  return EMPTY_PLACEHOLDERS.some((word) => plainText(word) === text)
}

/**
 * 单章合格判定（D3 + 14 号规范 §四）：正文（不含任何级别的小节标题）非空，
 * 且不能只是一句占位词；两种情况都可被「裁剪说明」标记豁免。
 * @param {string[]} body 该章正文行（不含章标题本身，含章内小节标题）
 * @returns {{empty:boolean, hasCrop:boolean}}
 */
export function sectionVerdict(body) {
  const prose = body.filter((line) => line.trim() !== '' && !/^\s*#{1,6}\s+/.test(line))
  return {
    empty: prose.length === 0 || isPlaceholderOnly(prose),
    hasCrop: body.join('\n').includes(CROP_MARK),
  }
}

// ── 参数 ─────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const opts = { json: false, report: false, root: process.cwd(), verbose: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--json') opts.json = true
    else if (arg === '--report') opts.report = true
    else if (arg === '--verbose' || arg === '-v') opts.verbose = true
    else if (arg === '--help' || arg === '-h') opts.help = true
    else if (arg === '--root') {
      const value = argv[i + 1]
      if (value === undefined || value === '' || value.startsWith('--')) {
        throw new FatalError('--root 缺少目录参数')
      }
      i += 1
      opts.root = value
    } else if (arg.startsWith('--root=')) {
      const value = arg.slice('--root='.length)
      if (value === '') throw new FatalError('--root 缺少目录参数')
      opts.root = value
    } else {
      throw new FatalError('未知参数 ' + arg)
    }
  }
  return opts
}

// ── 主流程 ───────────────────────────────────────────────────────────────────
/**
 * @param {string[]} argv
 * @returns {number} 退出码
 */
export function run(argv) {
  const opts = parseArgs(argv)
  if (opts.help) {
    process.stdout.write(USAGE + '\n')
    return 0
  }
  const root = path.resolve(opts.root)
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new FatalError('--root 指向的目录不存在:' + root)
  }
  const indexAbs = path.join(root, INDEX_DOC)
  if (!fs.existsSync(indexAbs) || !fs.statSync(indexAbs).isFile()) {
    throw new FatalError(
      '索引文档不存在:' + INDEX_DOC +
        '(门禁的判红范围由登记表决定;缺登记表不能当作「零服务」静默通过,按环境错误 exit 2)',
    )
  }
  const table = parseIndexDocument(readText(indexAbs))
  if (table.rows.length === 0) {
    throw new FatalError(
      '登记表中没有任何数据行:' + INDEX_DOC + '(0 行等于没校验任何服务,按环境错误处理,不报假绿)',
    )
  }

  const problems = []
  const skips = []
  let pass = 0
  const addProblem = (kind, file, line, detail) => {
    problems.push({ file, line, kind, detail })
  }
  const addSkip = (msg) => {
    skips.push(msg)
  }
  const addPass = () => {
    pass += 1
  }

  // 契约缓存：同一服务被多份文档引用时只解析一次；结构错误照样抛 FatalError（exit 2）。
  const contractCache = new Map()
  const contractOf = (svc) => {
    if (contractCache.has(svc)) return contractCache.get(svc)
    const rel = SERVICES_DIR + '/' + svc + '/docs/' + OPENAPI_NAME
    const abs = path.join(root, SERVICES_DIR, svc, 'docs', OPENAPI_NAME)
    const entry = fs.existsSync(abs) && fs.statSync(abs).isFile()
      ? { ok: true, rel, keys: parseContractKeys(readText(abs), rel) }
      : { ok: false, rel, keys: null }
    contractCache.set(svc, entry)
    return entry
  }

  /** 单个已交付服务的全部检查；返回该服务的统计（用于人类可读输出）。 */
  const checkDelivered = (row) => {
    const svc = row.code
    const isLib = row.type.toLowerCase().includes(TYPE_LIB)
    const expectedRel = SERVICES_DIR + '/' + svc + '/' + TECH_DOC
    const declared = row.docPath
    // 登记表路径只做「Windows 反斜杠 → /」「去 ./ 前缀」两步归一，**不做任何猜测式解析**：
    // 早先「哪个候选路径存在就用哪个」的写法，会让 services/<svc>/docs/old/tech.md 这类非规范位置
    // 因文件存在而蒙混过关（规范位置缺失时门禁假绿）。D1 / 14 号规范 §1.3 要求路径固定，故逐字比对。
    const docRel = declared === '' ? expectedRel : declared.replace(/\\/g, '/').replace(/^\.\//, '')
    const stats = {
      svc,
      isLib,
      docRel,
      kind: isLib ? '依赖库' : '进程型',
      sections: { ok: 0, total: 0 },
      selfCheck: { ok: 0, total: 0 },
      refs: { ok: 0, total: 0 },
      /** 命中的章节名（按骨架顺序，恒定打印；14 号规范 §8.2 要求门禁打印实际匹配到的章节）。 */
      matched: [],
      /** 命中位置（名称 ← 行号 + 原始 H2），--verbose 时打印。 */
      matchLines: [],
    }

    // ① 登记表路径必须**逐字等于** D1 约定位置 services/<svc>/docs/tech.md
    //    只校验「前缀 + basename」是不够的：services/<svc>/docs/old/tech.md 也满足前缀与文件名，
    //    于是规范位置缺失时门禁假绿。这里要求整串相等，子目录 / 其他文件名一律判红。
    if (docRel !== expectedRel) {
      addProblem(
        '存在性', INDEX_DOC, row.line,
        '登记表路径不是规范位置(必须逐字写作 ' + expectedRel + ';不接受子目录或其他文件名):「' +
          (declared || '(空)') + '」',
      )
    } else addPass()

    // ② 文档存在性
    const docAbs = path.join(root, docRel)
    if (!fs.existsSync(docAbs) || !fs.statSync(docAbs).isFile()) {
      addProblem('存在性', docRel, 0, '技术文档不存在(登记表标记「' + DELIVERED + '」)')
      return stats
    }
    addPass()

    let lines
    try {
      lines = readText(docAbs).split('\n')
    } catch (error) {
      addProblem('存在性', docRel, 0, '技术文档读不到:' + (error instanceof Error ? error.message : String(error)))
      return stats
    }

    const headings = scanH2(lines)
    const used = new Set()

    // ③ 一级标题含服务码（spec「交付完成的服务有技术文档」；14 号规范 §1.3）
    //    lib 同样要过这一关：_common 的标题也须含 `_common`，不能因为走 lib 分支就跳过身份校验。
    const h1 = lines.find((line) => /^#(?!#)\s+\S/.test(line))
    if (!h1) {
      addProblem('存在性', docRel, 0, '缺少一级标题(标题须含服务码「' + svc + '」)')
    } else if (!h1.toLowerCase().includes(svc.toLowerCase())) {
      addProblem('存在性', docRel, 0, '一级标题不含服务码「' + svc + '」:' + h1.trim())
    } else addPass()

    // ④ lib：只校五节机制（信封 / 幂等 / ID / 分片 / 缓存），且五节须按 14 号规范 §3.4 的顺序出现
    if (isLib) {
      /** 命中的机制节（name = LIB_SECTIONS 里的规范名，line = 标题行号），供 ④-2 判顺序。 */
      const libHits = []
      for (const name of LIB_SECTIONS) {
        stats.sections.total += 1
        const hit = findSection(headings, name, used, 'contains')
        if (!hit) {
          addProblem('章节', docRel, 0, '缺少机制节「' + name + '」(' + TYPE_LIB + ' 类型只校五节机制)')
          continue
        }
        used.add(hit.line)
        libHits.push({ name, line: hit.line })
        stats.matched.push(stripNumbering(hit.text))
        stats.matchLines.push(name + ' ← 第 ' + hit.line + ' 行「' + hit.raw + '」')
        const body = sectionLines(lines, headings, hit)
        const verdict = sectionVerdict(body)
        if (verdict.empty && !verdict.hasCrop) {
          addProblem(
            '裁剪', docRel, hit.line,
            '机制节「' + name + '」为空(或只有占位说明)且无「' + CROP_MARK + '」标记',
          )
        } else {
          addPass()
          stats.sections.ok += 1
        }
      }
      // ④-2 五节顺序（14 号规范 §3.4「五节齐全且顺序固定」）：只判存在性抓不到「把缓存节挪到信封之前」
      for (const violation of findLibOrderViolations(libHits)) {
        addProblem('机制节顺序', docRel, violation.line, violation.detail)
      }
      addSkip(svc + ': ' + TYPE_LIB + ' 类型按机制节校验(' + OPENAPI_NAME + ' 无公开 operation,路径引用校验跳过)')
      return stats
    }

    // ⑤ 章节齐备 + 每章非空 / 裁剪说明
    let appendixHit = null
    /** 命中的规范章节（name + 标题行号），供 ⑤-2 判顺序；只收命中项，额外 H2 小节不入列。 */
    const orderHits = []
    for (const name of [...CHAPTERS, APPENDIX]) {
      stats.sections.total += 1
      const hit = name === APPENDIX ? findAppendix(headings, used) : findSection(headings, name, used)
      if (!hit) {
        addProblem('章节', docRel, 0, '缺少章节「' + name + '」')
        continue
      }
      used.add(hit.line)
      if (name === APPENDIX) appendixHit = hit
      orderHits.push({ name, line: hit.line })
      stats.matched.push(stripNumbering(hit.text))
      stats.matchLines.push(name + ' ← 第 ' + hit.line + ' 行「' + hit.raw + '」')
      const body = sectionLines(lines, headings, hit)
      const verdict = sectionVerdict(body)
      if (verdict.empty && !verdict.hasCrop) {
        addProblem(
          '裁剪', docRel, hit.line,
          '章节「' + name + '」为空(或只有占位说明)且无「' + CROP_MARK + '」标记',
        )
      } else {
        addPass()
        stats.sections.ok += 1
      }
    }

    // ⑤-2 章节顺序（spec「章节顺序固定」）：命中的规范章节须按 14 号规范 §二 单调递增出现
    for (const violation of findOrderViolations(orderHits)) {
      addProblem('章节顺序', docRel, violation.line, violation.detail)
    }

    // ⑥ 附录「自检命令」小节引用的 scripts/*.mjs 必须存在
    if (appendixHit) {
      const appendixLines = sectionLines(lines, headings, appendixHit)
      const span = findSelfCheckSpan(appendixLines, appendixHit.text.includes(SELF_CHECK_MARK))
      if (!span) {
        addProblem('自检命令', docRel, appendixHit.line, '附录里没有「' + SELF_CHECK_MARK + '」小节')
      } else {
        const refs = new Map()
        for (let j = span.start; j < span.end; j += 1) {
          for (const rel of extractScriptRefs(appendixLines[j])) {
            if (!refs.has(rel)) refs.set(rel, appendixHit.line + j + 1)
          }
        }
        if (refs.size === 0) {
          addSkip(svc + ': 附录「' + SELF_CHECK_MARK + '」小节未引用任何 scripts/*.mjs,无脚本存在性可校验')
        }
        for (const [rel, line] of refs) {
          stats.selfCheck.total += 1
          const abs = path.join(root, rel)
          if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
            addPass()
            stats.selfCheck.ok += 1
          } else {
            addProblem('自检命令', docRel, line, '附录自检命令引用的脚本不存在:' + rel)
          }
        }
      }
    }

    // ⑦ 契约：已交付的进程型服务**无条件**解析一次自身契约,即使本文零 `METHOD /path` 引用。
    //    惰性解析(只在有引用时才读契约)会让「契约文件缺失」「paths: {}」在零引用文档上完全不被发现,
    //    而契约是进程型服务对外交付物的另一半,不能因为文档恰好没写引用就跳过(D7 检查项 3)。
    //    paths 非块式仍由 parseContractKeys 抛 FatalError(exit 2),与有引用时的行为一致。
    const ownContract = contractOf(svc)
    /** 同一文档内多次引用同一缺失契约时只报一条(不按每条引用刷屏)。 */
    const missingContractReported = new Set()
    const reportMissingContract = (svcName, contract, line) => {
      if (missingContractReported.has(svcName)) return
      missingContractReported.add(svcName)
      addProblem(
        '路径引用', docRel, line,
        '服务「' + svcName + '」没有契约:' + contract.rel + ' 不存在(已交付的进程型服务必须有 ' +
          OPENAPI_NAME + ';契约不存在时路径引用无从校验)',
      )
    }
    if (!ownContract.ok) reportMissingContract(svc, ownContract, 0)

    // ⑧ `METHOD /服务/路径` 引用须能在该服务契约的顶层 paths 中解析
    const seen = new Set()
    /** 抽到的引用条数(含只有服务前缀的引用),用于零引用时显式打印 SKIP。 */
    let refCandidates = 0
    for (let i = 0; i < lines.length; i += 1) {
      for (const ref of extractRefs(lines[i])) {
        refCandidates += 1
        const normalized = normalizePath(ref.raw)
        const segments = normalized.split('/').filter((s) => s !== '')
        if (segments.length < 2) {
          addSkip(
            svc + ': 引用「' + ref.method + ' ' + ref.raw + '」(第 ' + (i + 1) +
              ' 行)只有服务前缀,没有可比的路径段',
          )
          continue
        }
        const refSvc = segments[0]
        const key = opKey(ref.method, ref.raw)
        const dedupeKey = i + '\u0000' + key
        if (seen.has(dedupeKey)) continue
        seen.add(dedupeKey)
        stats.refs.total += 1
        const contract = contractOf(refSvc)
        if (!contract.ok) {
          reportMissingContract(refSvc, contract, i + 1)
        } else if (!contract.keys.has(key)) {
          addProblem(
            '路径引用', docRel, i + 1,
            '「' + ref.method + ' ' + ref.raw + '」在 ' + contract.rel + ' 的顶层 paths 中不存在(归一化后 ' + key + ')',
          )
        } else {
          addPass()
          stats.refs.ok += 1
        }
      }
    }
    // 零引用不是错误,但必须说出来:静默跳过会让「契约到底解析过没有」在输出里完全不可见
    if (refCandidates === 0) {
      addSkip(
        '路径引用：本文无 METHOD /path 引用(' + docRel + ';契约 ' + ownContract.rel +
          ' 已按 D7 检查项 3 无条件解析)',
      )
    }
    return stats
  }

  const undelivered = []
  const serviceStats = []
  for (const row of table.rows) {
    if (row.code === '') {
      addSkip('登记表第 ' + row.line + ' 行服务码为空,该行不计入统计')
      continue
    }
    if (!row.status.includes(DELIVERED)) {
      undelivered.push(row)
      continue
    }
    serviceStats.push(checkDelivered(row))
  }

  const fail = problems.length
  const exitCode = fail > 0 && !opts.report ? 1 : 0
  const libCount = serviceStats.filter((s) => s.isLib).length

  // ── JSON 模式：只输出 JSON，便于 `--json | jq` 与测试断言 ───────────────────
  if (opts.json) {
    const payload = {
      tool: 'check-service-tech-docs',
      root,
      index: INDEX_DOC,
      ok: fail === 0,
      summary: {
        pass,
        fail,
        skip: skips.length,
        rows: table.rows.length,
        delivered: serviceStats.length,
        undelivered: undelivered.length,
        undeliveredServices: undelivered.map((row) => row.code),
      },
      problems,
      skipped: skips,
    }
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n')
    return exitCode
  }

  // ── 人类可读输出 ───────────────────────────────────────────────────────────
  const out = []
  out.push(
    '服务技术文档一致性检查:' + INDEX_DOC + ' → ' + SERVICES_DIR + '/<svc>/' + TECH_DOC +
      (libCount > 0 ? ' + ' + TYPE_LIB + ' 五节机制' : ''),
  )
  out.push('  仓库根:' + root)
  out.push('  登记表:' + table.rows.length + ' 行(列按名定位:服务码 / 类型 / 文档路径 / 状态)')
  out.push(
    '  已交付 ' + serviceStats.length + ' 行(进程型 ' + (serviceStats.length - libCount) + ' / ' + TYPE_LIB + ' ' +
      libCount + ');未交付 ' + undelivered.length + ' 行(只统计,不判红)',
  )
  if (undelivered.length > 0) {
    out.push('    未交付服务码:' + undelivered.map((row) => row.code).join('、'))
  }
  out.push(
    '  口径:14 章 + 附录按「去编号后缀」匹配;每章非空或含「' + CROP_MARK + '」;附录「' + SELF_CHECK_MARK +
      '」引用的 scripts/*.mjs 必须存在;`METHOD /服务/路径` 须在该服务 ' + OPENAPI_NAME + ' 顶层 paths 可解析',
  )
  if (serviceStats.length > 0) {
    out.push('')
    out.push('  逐服务:')
    for (const stats of serviceStats) {
      if (stats.isLib) {
        out.push(
          '    ' + stats.svc + '(' + stats.kind + '): 机制节 ' + stats.sections.ok + '/' + stats.sections.total +
            ' · ' + stats.docRel,
        )
      } else {
        out.push(
          '    ' + stats.svc + '(' + stats.kind + '): 章节 ' + stats.sections.ok + '/' + stats.sections.total +
            ' · 自检命令 ' + stats.selfCheck.ok + '/' + stats.selfCheck.total +
            ' · 路径引用 ' + stats.refs.ok + '/' + stats.refs.total + ' · ' + stats.docRel,
        )
      }
    }
  }
  if (serviceStats.length > 0) {
    out.push('')
    out.push('  章节匹配(实际命中的 H2 名,按骨架顺序;行号与原文见 --verbose):')
    for (const stats of serviceStats) {
      out.push('    ' + stats.svc + ': ' + (stats.matched.length > 0 ? stats.matched.join(' · ') : '(无)'))
    }
  }
  if (opts.verbose && serviceStats.length > 0) {
    out.push('')
    for (const stats of serviceStats) {
      out.push('  章节匹配明细 ' + stats.svc + ':')
      for (const line of stats.matchLines) out.push('    ' + line)
    }
  }
  out.push('')
  for (const msg of skips) out.push('SKIP ' + msg)
  if (skips.length > 0) out.push('')
  if (fail === 0) {
    out.push('无差异:已交付服务的文档存在、章节齐备且非空、自检命令引用的脚本存在、路径引用可在契约中解析。')
  } else {
    out.push('差异(文件 | 断言 | 详情):')
    out.push('| 文件 | 断言 | 详情 |')
    for (const problem of problems) {
      out.push(
        '| ' + problem.file + (problem.line > 0 ? ':' + problem.line : '') + ' | ' + problem.kind + ' | ' +
          problem.detail + ' |',
      )
    }
  }
  out.push('')
  out.push('PASS ' + pass + ' / FAIL ' + fail + ' / SKIP ' + skips.length)
  if (opts.report) out.push('模式:--report(只报告不阻断,退出码 0)')
  process.stdout.write(out.join('\n') + '\n')
  return exitCode
}

/** 仅在被直接执行时跑主流程（被 import 时只暴露纯函数，便于自检）。 */
const invokedDirectly =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) {
  try {
    // 用 exitCode 而不是 process.exit()：Windows 管道下 process.exit 可能截断未刷出的 stdout
    process.exitCode = run(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(
      '✗ 检查执行失败:' + (error instanceof Error ? error.message : String(error)) + '\n',
    )
    if (error instanceof FatalError) process.stderr.write(USAGE + '\n')
    process.exitCode = 2
  }
}