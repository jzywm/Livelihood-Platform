#!/usr/bin/env node
/**
 * 接口文档「状态列」↔ 契约 (method, path) 的一致性检查器。
 *
 * 为什么需要这个脚本
 *   openspec/changes/add-prod-trade-contract-gap 的 spec(specs/contract-conformance/spec.md)有一条 Scenario:
 *     WHEN 某端点在契约中已定义,但 docs/api/04-接口文档.md 仍把状态标成「契约无」
 *     THEN 一致性检查报出该差异并阻断。
 *   design.md 的 Risk 缓解项也写了「一致性脚本覆盖 04-接口文档.md 的状态列」。
 *   而 scripts/check-doc-consistency.mjs 只有 4 条断言(README 契约版本 / 接口数 / 汇总章小节数 /
 *   E-P-C 编号引用),**不读 04 文档的状态列** —— 上面那条 Scenario 此前没有机械检出臂。
 *   本脚本补上这条臂:独立、零第三方依赖、只读(不写任何文件),不替换、不修改既有脚本。
 *
 * 两个判定方向(都以「契约 services/<svc>/docs/openapi.yaml 是唯一事实源」为准)
 *   判定**顺序**:先判 B(「已定」类措辞),再判 A(「契约无」类)。B 优先的后果是「原为契约无,现已定稿」
 *   这类过渡行按 B 判(它说的是「现在契约里有」),不会被 A 误判成 STALE;两者同现的行同时记入 --verbose
 *   的「混合措辞」清单,便于人工复核措辞是否该改写。
 *   B 文档虚报(先判):
 *     状态标「契约已定 / 已定稿 / 已有契约 / 契约已定义 / 契约完整 / 契约已补」类措辞,但**任何** yaml
 *     都没有该 (method, path) → FAIL,输出
 *       MISSING-CONTRACT <编号> <METHOD> <path> (docs:<行号>) 文档标「已定」但契约没有
 *   A 文档欠账(后判,本轮要修的):
 *     状态标「契约无」(**且不含 B 类措辞**),但该 (method, path) 已存在于**某个服务**的 yaml 里 → FAIL,输出
 *       STALE <编号> <METHOD> <path> (docs:<行号>) 契约已有但文档仍标契约无
 *   其余措辞(「沿用」「M1 已实现」「M2 占位」「本项目落地」「部分」…)的行:只统计、不判定,
 *   --verbose 里逐行列出。理由:这类行占本仓多数,它们的语义不是「契约有无」,纳入判定只会制造噪声。
 *
 * 文档表格的识别口径(先看清真实表头再解析,不假设列序)
 *   docs/api/04-接口文档.md 当前 19 张表(表数随文档增删变化,准确数以 --verbose 的「跳过表」统计为准),
 *   表头各不相同(「# | 方法 | 路径 | 用途 | 状态 | 来源」、「项 | 约定 | 出处」、「码 | 含义 | 码 | 含义」、
 *   「接口 | 入参 | 出参」、「监管端页面 | 复用接口 | 状态 | 缺口」…)。
 *   做法:按行扫 markdown,凡「| 行 + 紧随其后的 |---| 分隔行」构成一张表;表头各单元格按**名字**定位列
 *   (方法 / 路径 / 状态),因此列序变化、列数增减都不影响解析。
 *   列名别名(都先去掉空白与行内标记再比,大小写不敏感):
 *     方法 = 方法 / method / 请求方法 / HTTP 方法(http方法);路径 = 路径 / path / 接口路径 / url /
 *     接口地址 / **接口 / 地址**。「接口」「地址」是泛列名,同一张表里可能出现在说明列,因此只有当该表
 *   **没有**明确路径列时才升格为路径列(有明确路径列时以明确列为准);表算不算接口表另由三列齐备判定。
 *   只有**同时**认出「方法 + 路径 + 状态」三列的表才当接口表处理;其余表整张跳过,并在 verbose 里说明
 *   跳过原因(缺哪几列),不静默丢弃。§11.3 的「监管端页面 | 复用接口 | 状态 | 缺口」就是这样被跳过的:
 *   它的方法/路径混在一个自由文本单元格里,不是接口表。
 *   表内方法列不是 8 种 HTTP 方法之一、或路径列取不出以 / 开头的路径的行,记为「非接口行」,不计入判定。
 *
 * 契约解析(零依赖,不引 YAML 库)
 *   与 scripts/check-contract-drift.mjs 同一套块式思路(但本文件独立实现,不改那个文件):
 *   先把块标量(description/summary 的 `|` / `>` 正文)抹成空行,避免正文里缩进更深的 `/xxx:`、`get:` 被误读;
 *   再只看顶层 `paths:` 块内:缩进最浅的 `/` 开头键为 path,其下同层的 8 种 method 键为 operation。
 *   遇到 `paths: {}` 这类非块式写法、`/x: {get: {...}}` 这类流式 path item、或找不到 paths: 块,直接判
 *   **结构错误**(exit 2),不静默报「0 个 operation」—— 静默少解析会让本门禁假绿。
 *
 * 路径 → 服务名的映射(不硬编码服务清单)
 *   映射完全来自扫描到的 yaml 内容:每份 services/<svc>/docs/openapi.yaml 的 path 首段(`/prod` → prod)
 *   记为该服务;同一前缀被多个服务声明时并列。
 *   用途:B(虚报)差异行里指出「该路径前缀本应属于哪个服务」,便于定位去哪个 yaml 补接口;
 *   以及 verbose 的按服务统计。
 *
 * 模板段归一(仅在精确匹配失败时兜底)
 *   精确比较 `<METHOD> <path>`;不中时把路径里的 `{...}` 归一成 `{}` 再比一次(参数名不同但结构相同的端点
 *   算同一个端点)。走归一命中的行会在 verbose 里标注,便于发现「契约与文档参数名不一致」这种文档问题。
 *
 * 已知残留(当前仓库实测为绿的原因,写清楚避免被误读成「脚本没干活」)
 *   docs/api/04-接口文档.md 里 3 行状态仍是「契约无」:PRD-4 GET /prod/items/{itemId}/skus、
 *   PRD-5 GET /prod/items/{itemId}/reviews、TRD-7 POST /trade/orders/{orderId}/pay。
 *   这三个 (method, path) 在 services/prod/docs/openapi.yaml 与 services/trade/docs/openapi.yaml 中
 *   确实**不存在**(prod 只有 /prod/items/{itemId}/review 这个 POST,没有 reviews/skus;trade 没有 /pay)
 *   → 方向 A 不成立,不该报 STALE;方向 B 也不成立,因为状态写的是「契约无」而不是「契约已定」。
 *   它们是否该进契约属于接口设计决策,不是本脚本的判断范围。
 *
 * 契约文件缺失(不再静默跳过)
 *   services/<svc>/ 目录存在、但 docs/openapi.yaml 缺失或不可读 → 记一条 FAIL(该服务计入 FAIL 数,
 *   退出码 1),输出行:
 *     MISSING-CONTRACT services/<svc>/docs/openapi.yaml 目录存在但契约文件缺失/不可读
 *   例外:目录名以 `_` 或 `.` 开头的共享/隐藏模块(本仓 services/_common,契约与代码在根,不是带契约的
 *   业务服务)不要求 docs/openapi.yaml,--verbose 里逐条说明,不静默。
 *   --allow-missing-contract 放宽:同样的缺失只记 SKIP(仍逐条打印,退出码不受影响)。
 *
 * 输出与退出码
 *   样式与其它 scripts 一致:头部说明、逐条差异行、无差异时打印「无差异。」,
 *   末行汇总把两类「没判定」拆开计数:`PASS n / FAIL n / 未判定行 a / 跳过表 b`。
 *   PASS / FAIL 按**文档行**(契约文件缺失按条)计;未判定行 = 状态措辞不属两个方向的行(逐行进 verbose);
 *   跳过表 = 认不出「方法 + 路径 + 状态」三列而整张跳过的表(逐张行号见 verbose)。两者语义不同,不合并成一个 SKIP。
 *   退出码:0 全通过 / 1 有 FAIL / 2 用法或 IO/结构错误。
 *
 * 用法:node scripts/check-doc-contract-status.mjs [--verbose] [--root <dir>] [--self-test] [--allow-missing-contract]
 *   --verbose                打印判定统计、逐张跳过表的原因、未判定行、混合措辞、归一命中标注
 *   --root <p>               仓库根,默认 process.cwd()
 *   --self-test              用内存夹具(不写盘)+ %TEMP% 临时目录夹具(自清理)自检本脚本
 *   --allow-missing-contract 契约文件缺失只记 SKIP(默认严格:记 FAIL)
 * 退出码:0 全通过 / 1 有差异(自检:有断言不符) / 2 用法或 IO 错误
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

/** 被检查的接口文档(仓库相对路径)。 */
const DOC_REL = 'docs/api/04-接口文档.md'
/** 契约所在:services/<svc>/docs/openapi.yaml */
const SERVICES_DIR = 'services'
const YAML_REL = 'docs/openapi.yaml'
/** 8 种 HTTP method(OpenAPI 3 允许的全部)。 */
const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']
const METHOD_SET = new Set(HTTP_METHODS)

/** 状态列里表示「契约里已有/已定」的措辞(B 方向,**先**判定;「已定」压过「契约无」)。 */
const STATUS_DEFINED_RE = /契约已定|已定稿|已有契约|契约已定义|契约完整|契约已补/
/** 状态列里表示「契约里没有」的措辞(A 方向,后判;已含 B 类措辞的行按 B 判)。 */
const STATUS_MISSING_RE = /契约无|无契约|契约未含|契约未定义|契约未覆盖|不在契约/
/** 表头识别:按单元格名字定位列,不依赖列序(空白与行内标记先去掉)。 */
const HEADER_METHOD_RE = /^(方法|method|请求方法|http方法|http请求方法)$/i
/** 路径列的强列名(不会与说明列歧义)。 */
const HEADER_PATH_RE = /^(路径|path|接口路径|url|接口地址)$/i
/** 路径列的泛列名:可能出现在说明列,须该表另有明确方法列时才采信(见 mapColumns)。 */
const HEADER_PATH_LOOSE_RE = /^(接口|地址)$/
const HEADER_STATUS_RE = /^(状态|status)$/i
const HEADER_ID_RE = /^(#|编号|id|序号)$/i
const HEADER_DESC_RE = /^(用途|说明|描述|备注)$/
/** 共享/隐藏模块目录名:不要求自带 docs/openapi.yaml(见文件头「契约文件缺失」)。 */
const isSharedModuleName = (name) => /^[_.]/.test(String(name))
const USAGE = [
  '用法:node scripts/check-doc-contract-status.mjs [--verbose] [--root <dir>] [--self-test] [--allow-missing-contract]',
  '  --verbose                打印判定统计、跳过表原因、未判定行、混合措辞',
  '  --root <p>               仓库根,默认 process.cwd()',
  '  --self-test              内存夹具 + %TEMP% 临时目录夹具自检(不写仓库)',
  '  --allow-missing-contract 契约文件缺失只记 SKIP(默认严格:记 FAIL)',
  '退出码:0 全通过 / 1 有差异 / 2 用法或 IO 错误',
].join('\n')

class FatalError extends Error {}
class UsageError extends FatalError {}

// ── 通用工具 ─────────────────────────────────────────────────────────────────
const toPosix = (p) => p.split(path.sep).join('/')
/** 读文本:统一换行、去 BOM。 */
function readText(abs) {
  const t = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t
}
/** 去掉 markdown 行内标记(反引号/加粗/斜体),用于取值与表头比较。 */
const stripInline = (cell) =>
  String(cell == null ? '' : cell)
    .replace(/`/g, '')
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .trim()
/** 路径首段:`/prod/items` → prod;`/` → ''。 */
function firstSegment(p) {
  const m = /^\/([^/?#]+)/.exec(String(p || ''))
  return m ? m[1] : ''
}
/** 模板段归一:参数名不同但结构相同的路径视为同一端点(仅在精确匹配失败时使用)。 */
const normalizePath = (p) => String(p || '').replace(/\{[^}]*\}/g, '{}').replace(/\/+$/, '')
/**
 * 状态措辞分类:'defined' | 'missing' | 'mixed' | 'other'。
 * 顺序要紧:先认 B(「已定」类),再认 A(「契约无」类)。两者同现(如「原为契约无,现已定稿」)返回 'mixed',
 * 由 evaluate 按 B 方向判定(a 方向是「现在仍标契约无」,过渡行不是),并计入 verbose 的混合措辞清单。
 */
export function classifyStatus(status) {
  const text = stripInline(status)
  const defined = STATUS_DEFINED_RE.test(text)
  const missing = STATUS_MISSING_RE.test(text)
  if (defined && missing) return 'mixed'
  if (defined) return 'defined'
  if (missing) return 'missing'
  return 'other'
}

// ── 契约:块式 openapi.yaml 的 operation 提取(零依赖) ────────────────────────
const indentWidth = (line) => {
  let n = 0
  while (n < line.length && line[n] === ' ') n += 1
  return n
}
/** 块标量起始:`description: |` / `summary: >-` 等。 */
const BLOCK_SCALAR_RE = /(?:^|[:\s])[|>][+-]?\d*$/

/**
 * 把块标量正文抹成空行(行号与缩进不变),避免正文里缩进更深的 `/xxx:`、`get:` 被当成 path / method。
 * 抹成空行而不是删除,保证报错行号仍对得上原文件。
 */
function blankBlockScalarBodies(lines) {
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
    if (trimmed !== '' && !trimmed.startsWith('#') && BLOCK_SCALAR_RE.test(trimmed)) {
      bodyIndent = indentWidth(raw)
    }
  }
  return out
}

/**
 * 解析一份块式 openapi.yaml 的 operation 列表。
 * 只认:顶层 `paths:` → 缩进最浅的 `/` 开头键为 path → 该 path item 同层的 HTTP method 键。
 * @returns {{operations: Array<{method:string, path:string, line:number}>}}
 */
export function parseYamlOperations(text) {
  const lines = blankBlockScalarBodies(String(text).split('\n'))
  const operations = []
  let inPaths = false
  let pathsIndent = 0
  let pathIndent = -1
  let childIndent = -1
  let currentPath = null

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const trimmed = raw.trim()
    if (!inPaths) {
      const m = /^(\s*)paths\s*:(.*)$/.exec(raw)
      if (!m) continue
      if (m[1].length !== 0) {
        // 缩进的 paths: 不是顶层契约结构(本仓不存在,出现即结构错误)
        throw new FatalError('paths 不在顶层(第 ' + (i + 1) + ' 行)')
      }
      if (m[2].trim() !== '' && !/^#/.test(m[2].trim())) {
        throw new FatalError('paths 不是块式写法(只支持 "paths:" 换行后缩进的块式 YAML,第 ' + (i + 1) + ' 行)')
      }
      inPaths = true
      pathsIndent = 0
      continue
    }
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const indent = indentWidth(raw)
    if (indent <= pathsIndent) break // 回到顶层兄弟键,paths 块结束
    if (pathIndent < 0) pathIndent = indent

    if (indent === pathIndent) {
      // path 键:`/prod/items:` 或 `"/prod/items":`(允许行尾注释)
      const keyMatch = trimmed.match(/^(?:"([^"]+)"|'([^']+)'|(\S[^:]*?))\s*:\s*(?:#.*)?$/)
      if (!keyMatch) {
        // 形如 `  /prod/items: {get: {...}}` 的流式 path item:不是块式结构 → 结构错误。
        // 放宽成「静默 0 个 operation」会让契约里已有的 operation 被当成没有,门禁假绿。
        const flow = /^(?:"([^"]+)"|'([^']+)'|([^\s:][^:]*?))\s*:\s*(\S.*)$/.exec(trimmed)
        const flowKey = flow ? (flow[1] ?? flow[2] ?? flow[3].trim()) : ''
        if (flowKey.startsWith('/')) {
          throw new FatalError(
            'path item 不是块式写法(只支持 "/path:" 换行后缩进的块式 YAML,第 ' + (i + 1) + ' 行:' + trimmed + ')',
          )
        }
      }
      const key = keyMatch ? (keyMatch[1] ?? keyMatch[2] ?? keyMatch[3].trim()) : null
      currentPath = key && key.startsWith('/') ? key : null
      childIndent = -1
      continue
    }
    if (currentPath === null) continue
    if (childIndent < 0) childIndent = indent
    if (indent !== childIndent) continue // 更深层的 get: 不是 path item 的 method
    const methodMatch = trimmed.match(/^([A-Za-z]+)\s*:\s*(?:#.*)?$/)
    if (!methodMatch) continue
    const method = methodMatch[1].toLowerCase()
    if (!METHOD_SET.has(method)) continue // parameters / summary / servers / $ref 等
    operations.push({ method: method.toUpperCase(), path: currentPath, line: i + 1 })
  }
  if (!inPaths) throw new FatalError('未找到顶层 paths: 块(不是合法 OpenAPI 结构,或文件为空)')
  return { operations }
}

/**
 * 扫描 services/<svc>/docs/openapi.yaml(服务清单来自目录实际内容,不硬编码)。
 * 目录存在但契约缺失/不可读**不再静默跳过**:记入 missing,由 run() 按严格模式计 FAIL
 * (--allow-missing-contract 时只记 SKIP)。以 `_`/`.` 开头的共享/隐藏模块不要求自带契约,记入 sharedModules。
 * @returns {{contracts:Array<{service:string, yamlPath:string, operations:Array<{method:string,path:string,line:number}>}>,
 *   missing:Array<{service:string, yamlPath:string, reason:string}>, sharedModules:string[]}}
 */
export function scanContracts(servicesDir) {
  let entries
  try {
    entries = fs.readdirSync(servicesDir, { withFileTypes: true })
  } catch (error) {
    throw new FatalError('读不到服务目录 ' + servicesDir + ':' + error.message)
  }
  const contracts = []
  const missing = []
  const sharedModules = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (isSharedModuleName(entry.name)) {
      sharedModules.push(entry.name)
      continue
    }
    const abs = path.join(servicesDir, entry.name, YAML_REL)
    const yamlPath = toPosix(path.join(SERVICES_DIR, entry.name, YAML_REL))
    let text
    try {
      if (!fs.statSync(abs).isFile()) throw new Error('不是普通文件')
      text = readText(abs)
    } catch (error) {
      const reason =
        error && error.code === 'ENOENT'
          ? '不存在'
          : error && error.code === 'EACCES'
            ? '不可读(权限不足)'
            : error instanceof Error ? error.message : String(error)
      missing.push({ service: entry.name, yamlPath, reason })
      continue
    }
    let operations
    try {
      operations = parseYamlOperations(text).operations
    } catch (error) {
      throw new FatalError(
        '契约解析失败 ' + yamlPath + ':' + (error instanceof Error ? error.message : String(error)),
      )
    }
    contracts.push({ service: entry.name, yamlPath, operations })
  }
  return {
    contracts: contracts.sort((a, b) => a.service.localeCompare(b.service)),
    missing,
    sharedModules: sharedModules.sort(),
  }
}

// ── 文档:markdown 表格解析与接口行抽取 ───────────────────────────────────────
const isPipeRow = (line) => /^\s*\|/.test(line)
const isSeparatorRow = (line) => {
  if (!isPipeRow(line)) return false
  const cells = splitRow(line).filter((c) => c !== '')
  return cells.length > 0 && cells.every((c) => /^:?-{1,}:?$/.test(c.replace(/\s+/g, '')))
}
/** 按未转义的 | 切单元格(首尾管线去掉)。 */
export function splitRow(line) {
  let s = String(line).trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  const cells = []
  let cur = ''
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '|'
      i += 1
      continue
    }
    if (ch === '|') {
      cells.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  cells.push(cur)
  return cells.map((c) => c.trim())
}

/**
 * 扫出文档里所有 markdown 表:表头行 + 紧随分隔行 + 若干数据行。
 * @returns {Array<{header:string[], startLine:number, body:Array<{cells:string[], line:number}>}>}
 */
export function parseDocTables(text) {
  const lines = String(text).split('\n')
  const tables = []
  for (let i = 0; i < lines.length; i += 1) {
    if (!isPipeRow(lines[i])) continue
    if (i + 1 >= lines.length || !isSeparatorRow(lines[i + 1])) continue
    const header = splitRow(lines[i])
    const body = []
    let j = i + 2
    for (; j < lines.length; j += 1) {
      if (!isPipeRow(lines[j])) break
      if (isSeparatorRow(lines[j])) continue
      body.push({ cells: splitRow(lines[j]), line: j + 1 })
    }
    tables.push({ header, startLine: i + 1, body })
    i = j - 1
  }
  return tables
}

/**
 * 表头 → 列下标(按名字定位,与列序无关)。
 * 「接口」「地址」这类泛列名先记到 pathLoose,只在没有明确路径列时升格为路径列
 * —— 否则「| 页面 | 接口 | 说明 |」这种表的说明列会被当成路径列。
 * 是否「像接口表」不在这里判:extractRows 统一按「方法 + 路径 + 状态」三列是否齐备决定整表跳过。
 */
export function mapColumns(header) {
  const map = { id: -1, method: -1, path: -1, pathLoose: -1, status: -1, desc: -1 }
  header.forEach((cell, i) => {
    const t = stripInline(cell).replace(/\s+/g, '')
    if (map.method < 0 && HEADER_METHOD_RE.test(t)) map.method = i
    if (map.path < 0 && HEADER_PATH_RE.test(t)) map.path = i
    if (map.pathLoose < 0 && HEADER_PATH_LOOSE_RE.test(t)) map.pathLoose = i
    if (map.status < 0 && HEADER_STATUS_RE.test(t)) map.status = i
    if (map.id < 0 && HEADER_ID_RE.test(t)) map.id = i
    if (map.desc < 0 && HEADER_DESC_RE.test(t)) map.desc = i
  })
  // 泛列名在没有明确路径列时直接升格:升格与否只取决于该表有没有路径列。
  // 旧实现还要求「同表有方法列」,但缺方法列的表无论如何都会被 extractRows 跳过,该条件恒不生效(死条件)。
  if (map.path < 0 && map.pathLoose >= 0) map.path = map.pathLoose
  return map
}

/** 从路径单元格里取出以 / 开头的路径(容忍反引号/行内说明)。 */
export function extractPath(cell) {
  const text = stripInline(cell)
  const head = text.split(/\s+/)[0] || ''
  const tail = (s) => s.replace(/[，,。；;、）)]+$/, '')
  if (head.startsWith('/')) return tail(head)
  const m = /(?:^|[\s（(])(\/[^\s）)`]*)/.exec(text)
  return m ? tail(m[1]) : ''
}

/**
 * 从表格里抽接口行,同时记下被跳过的表与被忽略的行。
 * @returns {{rows:Array<{id:string, method:string, path:string, status:string, line:number}>,
 *   skippedTables:Array<{line:number, header:string, lack:string}>,
 *   nonApiRows:Array<{line:number, reason:string}>}}
 */
export function extractRows(tables) {
  const rows = []
  const skippedTables = []
  const nonApiRows = []
  for (const table of tables) {
    const map = mapColumns(table.header)
    const lacks = []
    if (map.method < 0) lacks.push('方法')
    if (map.path < 0) lacks.push('路径')
    if (map.status < 0) lacks.push('状态')
    if (lacks.length > 0) {
      skippedTables.push({
        line: table.startLine,
        header: table.header.join(' | '),
        lack: lacks.join('、'),
      })
      continue
    }
    for (const row of table.body) {
      const methodRaw = stripInline(row.cells[map.method] ?? '').toUpperCase()
      if (!METHOD_SET.has(methodRaw.toLowerCase())) {
        nonApiRows.push({ line: row.line, reason: '方法列不是 HTTP 方法:「' + (row.cells[map.method] ?? '') + '」' })
        continue
      }
      const apiPath = extractPath(row.cells[map.path] ?? '')
      if (!apiPath) {
        nonApiRows.push({ line: row.line, reason: '路径列取不出以 / 开头的路径:「' + (row.cells[map.path] ?? '') + '」' })
        continue
      }
      const id = map.id >= 0 ? stripInline(row.cells[map.id] ?? '') : ''
      rows.push({
        id: id === '' ? 'L' + row.line : id,
        method: methodRaw,
        path: apiPath,
        status: stripInline(row.cells[map.status] ?? ''),
        line: row.line,
      })
    }
  }
  return { rows, skippedTables, nonApiRows }
}

// ── 判定 ─────────────────────────────────────────────────────────────────────
/**
 * 判定一份文档文本 + 一组契约。
 * @param {string} docText
 * @param {Array<{service:string, yamlPath:string, operations:Array<{method:string,path:string,line:number}>}>} contracts
 */
export function evaluate(docText, contracts) {
  const exact = new Map()
  const fuzzy = new Map()
  const prefixToServices = new Map()
  let opCount = 0
  for (const contract of contracts || []) {
    for (const op of contract.operations || []) {
      opCount += 1
      const method = String(op.method || '').toUpperCase()
      const hit = { service: contract.service, yamlPath: contract.yamlPath, line: op.line, path: op.path }
      const key = method + ' ' + op.path
      if (!exact.has(key)) exact.set(key, hit)
      const fk = method + ' ' + normalizePath(op.path)
      if (!fuzzy.has(fk)) fuzzy.set(fk, hit)
      const seg = firstSegment(op.path)
      if (seg !== '') {
        if (!prefixToServices.has(seg)) prefixToServices.set(seg, new Set())
        prefixToServices.get(seg).add(contract.service)
      }
    }
  }

  const { rows, skippedTables, nonApiRows } = extractRows(parseDocTables(docText))
  const stale = []
  const missing = []
  const other = []
  const mixed = []
  let pass = 0
  let fail = 0
  for (const row of rows) {
    const kind = classifyStatus(row.status)
    const exactKey = row.method + ' ' + row.path
    const isExact = exact.has(exactKey)
    const hit = isExact ? exact.get(exactKey) : fuzzy.get(row.method + ' ' + normalizePath(row.path))
    if (kind === 'missing') {
      if (hit) {
        stale.push({ ...row, contract: hit, viaTemplate: !isExact })
        fail += 1
      } else {
        pass += 1
      }
      continue
    }
    if (kind === 'defined' || kind === 'mixed') {
      // B 方向优先:同时含「已定」与「契约无」的过渡行按「契约里有」判,不送 A 方向
      if (kind === 'mixed') mixed.push({ ...row, verdict: hit ? 'B-PASS(契约已有)' : 'B-MISSING(契约没有)' })
      if (hit) {
        pass += 1
      } else {
        missing.push({ ...row, candidates: [...(prefixToServices.get(firstSegment(row.path)) || [])] })
        fail += 1
      }
      continue
    }
    other.push(row)
  }
  const skip = other.length + skippedTables.length
  return {
    rows,
    stale,
    missing,
    other,
    mixed,
    skippedTables,
    nonApiRows,
    pass,
    fail,
    skip,
    opCount,
    prefixToServices,
  }
}

/** 差异行渲染(A → STALE,B → MISSING-CONTRACT),格式固定,便于 grep。 */
export function renderDiffLines(result) {
  const lines = []
  for (const row of result.stale) {
    lines.push(
      'STALE ' + row.id + ' ' + row.method + ' ' + row.path + ' (docs:' + row.line + ') ' +
        '契约已有但文档仍标契约无' +
        ' [契约 ' + row.contract.service + ' ' + row.contract.yamlPath + ':' + row.contract.line + ']' +
        (row.viaTemplate ? ' [按模板段归一命中]' : ''),
    )
  }
  for (const row of result.missing) {
    const where =
      row.candidates.length > 0
        ? '路径前缀 /' + firstSegment(row.path) + ' 属于服务 ' + row.candidates.join('/') + ',该契约无此 operation'
        : '路径前缀 /' + firstSegment(row.path) + ' 未出现在任何 yaml 中'
    lines.push(
      'MISSING-CONTRACT ' + row.id + ' ' + row.method + ' ' + row.path + ' (docs:' + row.line + ') ' +
        '文档标「已定」但契约没有' + ' [' + where + ']',
    )
  }
  return lines
}

// ── 参数与主流程 ─────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const opts = { root: process.cwd(), verbose: false, selfTest: false, help: false, allowMissingContract: false }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--verbose' || a === '-v') opts.verbose = true
    else if (a === '--self-test') opts.selfTest = true
    else if (a === '--allow-missing-contract') opts.allowMissingContract = true
    else if (a === '--help' || a === '-h') opts.help = true
    else if (a === '--root') {
      const v = argv[i + 1]
      if (!v || v.startsWith('--')) throw new UsageError('--root 需要一个目录参数')
      i += 1
      opts.root = v
    } else if (a.startsWith('--root=')) {
      const v = a.slice('--root='.length)
      if (v === '') throw new UsageError('--root 需要一个目录参数')
      opts.root = v
    } else throw new UsageError('未知选项:' + a)
  }
  return opts
}

/**
 * 主流程:检查仓库存量文档,或跑自检。
 * @param {string[]} argv
 * @param {{out?:(s:string)=>void, err?:(s:string)=>void}} [io]
 * @returns {number} 退出码
 */
export function run(argv, io = {}) {
  const write = io.out || ((s) => process.stdout.write(s))
  const opts = parseArgs(argv)
  if (opts.help) {
    write(USAGE + '\n')
    return 0
  }
  if (opts.selfTest) return runSelfTest(write)

  const root = path.resolve(opts.root)
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new UsageError('--root 指向的目录不存在:' + root)
  }
  const docAbs = path.join(root, DOC_REL)
  if (!fs.existsSync(docAbs) || !fs.statSync(docAbs).isFile()) {
    throw new UsageError('找不到接口文档:' + DOC_REL + '(仓库根 ' + root + ')')
  }
  const servicesDir = path.join(root, SERVICES_DIR)
  if (!fs.existsSync(servicesDir) || !fs.statSync(servicesDir).isDirectory()) {
    throw new UsageError('仓库内没有 services/ 目录:' + servicesDir)
  }
  const { contracts, missing, sharedModules } = scanContracts(servicesDir)
  if (contracts.length === 0 && missing.length === 0) {
    throw new UsageError('在 ' + SERVICES_DIR + '/*/' + YAML_REL + ' 下没有找到任何契约(无对照,不判红也不假绿)')
  }
  const result = evaluate(readText(docAbs), contracts)
  // 契约文件缺失:默认严格计 FAIL(不再静默跳过);--allow-missing-contract 时只记 SKIP
  const missingContractLines = []
  const missingContractSkips = []
  for (const item of missing) {
    if (opts.allowMissingContract) {
      missingContractSkips.push(
        'SKIP 契约缺失 ' + item.yamlPath + '(服务目录存在但契约文件' + item.reason + ';' +
          '--allow-missing-contract 放宽,不计 FAIL)',
      )
    } else {
      missingContractLines.push(
        'MISSING-CONTRACT-FILE ' + item.yamlPath + ' 服务目录存在但契约文件' + item.reason + ',' +
          '该服务计入 FAIL(放宽用 --allow-missing-contract)',
      )
    }
  }
  const failTotal = result.fail + missingContractLines.length

  // ── 输出 ───────────────────────────────────────────────────────────────────
  const out = []
  out.push('接口文档状态列一致性检查:' + DOC_REL + ' 的状态列 ↔ ' + SERVICES_DIR + '/*/' + YAML_REL)
  out.push('  仓库根:' + root)
  out.push(
    '  契约 ' + contracts.length + ' 份 / ' + result.opCount + ' 个 operation(' +
      contracts.map((c) => c.service).join('、') + ')' +
      (missing.length > 0 ? ';缺失 ' + missing.length + ' 份(' + missing.map((m) => m.service).join('、') + ')' : ''),
  )
  out.push('  文档 ' + result.rows.length + ' 行接口(状态列可判定的口径见下)')
  out.push('  口径:先判 B(状态「契约已定/已定稿/已有契约」+ 契约没有 → MISSING-CONTRACT),' +
    '再判 A(状态「契约无」+ 契约已有 → STALE);两者同现的过渡行按 B 判并记入混合措辞;其余措辞只统计')

  if (opts.verbose) {
    const kindOf = (r) => classifyStatus(r.status)
    const staleHit = result.stale.length
    const definedRows = result.rows.filter((r) => kindOf(r) === 'defined' || kindOf(r) === 'mixed').length
    const missingHit = result.missing.length
    const missingRows = result.rows.filter((r) => kindOf(r) === 'missing').length
    out.push('')
    out.push('统计(--verbose):')
    out.push('  B 口径(状态「契约已定」类,含混合措辞):判定 ' + definedRows + ' 行,契约没有 ' + missingHit + ' 行(→MISSING-CONTRACT)')
    out.push('  A 口径(状态「契约无」,已排除混合措辞):判定 ' + missingRows + ' 行,契约已有 ' + staleHit + ' 行(→STALE)')
    out.push('  混合措辞(同时含「已定」与「契约无」,按 B 判、不计 A):' + result.mixed.length + ' 行')
    out.push('  未判定行(状态为其它措辞):' + result.other.length + ' 行')
    out.push('  跳过表(认不出「方法+路径+状态」三列):' + result.skippedTables.length + ' 张')
    out.push('  非接口行(方法列不是 HTTP 方法):' + result.nonApiRows.length + ' 行')
    if (sharedModules.length > 0) {
      out.push('  共享模块(以 _ 或 . 开头,不要求自带 docs/openapi.yaml):' + sharedModules.join('、'))
    }
    for (const item of missingContractSkips) out.push('  ' + item)
    const byService = new Map()
    for (const row of result.rows) {
      const seg = firstSegment(row.path)
      const names = result.prefixToServices.get(seg)
      const label = names && names.size > 0 ? [...names].join('/') : '(前缀未出现在契约中)'
      byService.set(label, (byService.get(label) || 0) + 1)
    }
    out.push('  按服务(按路径前缀映射,映射来自 yaml 内容):' +
      [...byService.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => k + ' ' + v + ' 行').join(';'))
    // 分服务计数(只统计、不判红):契约 operation / 文档已登记 / 未登记。
    // 「已登记」按 (method, 归一 path) 与契约 operation 对齐,同一 operation 被多行登记只算一次。
    const opsByService = new Map()
    const opService = new Map()
    for (const contract of contracts) {
      opsByService.set(contract.service, contract.operations.length)
      for (const op of contract.operations) {
        const key = String(op.method).toUpperCase() + ' ' + normalizePath(op.path)
        if (!opService.has(key)) opService.set(key, contract.service)
      }
    }
    const registeredByService = new Map(contracts.map((c) => [c.service, new Set()]))
    for (const row of result.rows) {
      const key = row.method + ' ' + normalizePath(row.path)
      const service = opService.get(key)
      if (service) registeredByService.get(service).add(key)
    }
    let opGrand = 0
    let registeredGrand = 0
    out.push('  分服务(契约 op / 已登记 / 未登记;只统计、不判红):')
    for (const service of [...opsByService.keys()].sort((a, b) => a.localeCompare(b))) {
      const ops = opsByService.get(service)
      const registered = registeredByService.get(service).size
      opGrand += ops
      registeredGrand += registered
      out.push('    ' + service + ': 契约 op ' + ops + ' / 已登记 ' + registered + ' / 未登记 ' + (ops - registered))
    }
    out.push('    合计: 契约 op ' + opGrand + ' / 已登记 ' + registeredGrand + ' / 未登记 ' + (opGrand - registeredGrand))
    for (const row of result.mixed) {
      out.push('  混合 ' + row.id + ' ' + row.method + ' ' + row.path + ' (docs:' + row.line + ') 状态「' +
        row.status + '」→ ' + row.verdict)
    }
    for (const table of result.skippedTables) {
      out.push('SKIP 跳过表 ' + DOC_REL + ':' + table.line + ' 表头「' + table.header + '」缺「' + table.lack + '」列,不是接口表')
    }
    for (const row of result.nonApiRows) {
      out.push('  忽略行 ' + DOC_REL + ':' + row.line + ' ' + row.reason)
    }
    for (const row of result.other) {
      out.push('  未判定行 ' + row.id + ' ' + row.method + ' ' + row.path + ' (docs:' + row.line + ') 状态「' + row.status + '」')
    }
  } else {
    for (const item of missingContractSkips) out.push(item)
  }

  const diffLines = renderDiffLines(result)
  out.push('')
  if (missingContractLines.length === 0 && diffLines.length === 0) {
    out.push('无差异。')
  } else {
    out.push('差异(状态列 ↔ 契约;A = 文档仍标「契约无」但契约已有,B = 文档标「契约已定」但契约没有,' +
      '契约缺失 = 服务目录在但 docs/openapi.yaml 缺失/不可读):')
    for (const line of missingContractLines) out.push('  ' + line)
    for (const line of diffLines) out.push('  ' + line)
  }
  out.push('')
  out.push(
    'PASS ' + result.pass + ' / FAIL ' + failTotal +
      ' / 未判定行 ' + result.other.length + ' / 跳过表 ' + result.skippedTables.length,
  )
  write(out.join('\n') + '\n')
  return failTotal > 0 ? 1 : 0
}

// ── 自检:内存夹具 + %TEMP% 临时目录夹具 ────────────────────────────────────
/** 内存夹具的契约构造:[[method, path, line?], ...] → contracts 数组。 */
function fixtureContracts(map) {
  return Object.keys(map).map((service) => ({
    service,
    yamlPath: 'services/' + service + '/' + YAML_REL,
    operations: map[service].map(([method, apiPath, line]) => ({
      method,
      path: apiPath,
      line: typeof line === 'number' ? line : 1,
    })),
  }))
}

const FIXTURE_HEAD = ['| # | 方法 | 路径 | 用途 | 状态 | 来源 |', '|---|---|---|---|---|---|']
const fixtureDoc = (rows) => ['# 八、夹具服务', ''].concat(FIXTURE_HEAD, rows).join('\n')

/** 判定结果的紧凑摘要,用于自检的「期望 / 实际」逐字比对(mixed 仅在出现时追加,便于逐字比对)。 */
export function summarize(result) {
  const ids = (list) => (list.length === 0 ? '-' : list.map((r) => r.id + ' ' + r.method + ' ' + r.path).join(','))
  return (
    'A=' + result.stale.length + '[' + ids(result.stale) + '] ' +
    'B=' + result.missing.length + '[' + ids(result.missing) + '] ' +
    'O=' + result.other.length + ' T=' + result.skippedTables.length + ' ' +
    'P=' + result.pass + ' F=' + result.fail + ' S=' + result.skip +
    (result.mixed && result.mixed.length > 0 ? ' MX=' + result.mixed.length + '[' + ids(result.mixed) + ']' : '')
  )
}

/**
 * 「整表跳过」用例的断言:在 summarize 之外核对「缺哪几列」。
 * 只断言 T=1 的话,缺任意列都成立,测不出具体缺的是哪一列(用例 4 旧夹具就是这样名不副实的)。
 */
const summarizeWithLack = (testCase) => {
  const result = evaluate(testCase.doc, testCase.contracts)
  const lack = result.skippedTables.length === 1 ? result.skippedTables[0].lack : '-'
  return summarize(result) + ' 跳过原因=' + lack
}

/** 内存夹具用例:全部在内存里跑,不写盘。 */
function buildSelfTestCases() {
  return [
    {
      name: 'A 命中:状态「契约无」但契约已有 → STALE',
      doc: fixtureDoc([
        '| PRD-9 | GET | `/prod/seckill/activities` | 秒杀列表 | **本期新增**（契约无） | 本项目新增 |',
      ]),
      contracts: fixtureContracts({ prod: [['GET', '/prod/seckill/activities', 10]] }),
      expected: 'A=1[PRD-9 GET /prod/seckill/activities] B=0[-] O=0 T=0 P=0 F=1 S=0',
    },
    {
      name: 'B 命中:状态「契约已定」但契约没有 → MISSING-CONTRACT',
      doc: fixtureDoc([
        '| TRD-9 | POST | `/trade/orders/{orderId}/pay` | 模拟支付 | **本期新增**（契约已定） | 本项目新增 |',
      ]),
      contracts: fixtureContracts({ trade: [['GET', '/trade/orders', 40]] }),
      expected: 'A=0[-] B=1[TRD-9 POST /trade/orders/{orderId}/pay] O=0 T=0 P=0 F=1 S=0',
    },
    {
      name: '状态「沿用」不判定:契约有没有都不报,只统计',
      doc: fixtureDoc([
        '| PRD-1 | GET | `/prod/items` | 商品列表 | 沿用（契约 M2 占位） | paths./prod/items |',
      ]),
      contracts: fixtureContracts({ prod: [['GET', '/prod/seckill/activities', 10]] }),
      expected: 'A=0[-] B=0[-] O=1 T=0 P=0 F=0 S=1',
    },
    {
      // 旧夹具「页面 | 接口 | 说明」同时缺方法列与路径列,「缺状态列」这条从未被单独验证。
      // 现在保留方法列 + 路径列、只缺状态列,并把跳过原因纳入断言 → 才能真正测到「缺状态列」。
      name: '表格只缺「状态」列(有方法列 + 路径列)→ 整张跳过,不判定、不报错',
      doc: [
        '# 十、页面映射',
        '',
        '| # | 方法 | 路径 | 用途 | 说明 |',
        '|---|---|---|---|---|',
        '| 1 | GET | `/acc/captcha` | 验证码 | 复用 |',
      ].join('\n'),
      contracts: fixtureContracts({ acc: [['GET', '/acc/captcha', 5]] }),
      check: summarizeWithLack,
      expected: 'A=0[-] B=0[-] O=0 T=1 P=0 F=0 S=1 跳过原因=状态',
    },
    {
      name: '两个方向都一致(真无差异) → PASS 2 不误报',
      doc: fixtureDoc([
        '| PRD-4 | GET | `/prod/items/{itemId}/skus` | SKU 列表 | **本期新增**（契约无） | 本项目新增 |',
        '| PRD-6 | GET | `/prod/seckill/activities` | 秒杀列表 | **本期新增**（契约已定） | 本项目新增 |',
      ]),
      contracts: fixtureContracts({ prod: [['GET', '/prod/seckill/activities', 10]] }),
      expected: 'A=0[-] B=0[-] O=0 T=0 P=2 F=0 S=0',
    },
    {
      name: '模板段参数名不同 → 按归一命中仍报 STALE',
      doc: fixtureDoc([
        '| PRD-5 | GET | `/prod/items/{itemId}/reviews` | 评价列表 | **本期新增**（契约无） | 本项目新增 |',
      ]),
      contracts: fixtureContracts({ prod: [['GET', '/prod/items/{id}/reviews', 300]] }),
      expected: 'A=1[PRD-5 GET /prod/items/{itemId}/reviews] B=0[-] O=0 T=0 P=0 F=1 S=0',
    },
    {
      // 修复 1:先判 B 再判 A。过渡措辞同时含「契约无」与「已定稿」,旧实现先判 A → 假 STALE
      name: '混合措辞「原为契约无,现已定稿」+ 契约已有 → 按 B 判(不报 STALE),记入混合措辞',
      doc: fixtureDoc([
        '| PRD-9 | GET | `/prod/seckill/activities` | 秒杀列表 | 原为契约无，现已定稿 | 本项目新增 |',
      ]),
      contracts: fixtureContracts({ prod: [['GET', '/prod/seckill/activities', 10]] }),
      expected: 'A=0[-] B=0[-] O=0 T=0 P=1 F=0 S=0 MX=1[PRD-9 GET /prod/seckill/activities]',
    },
    {
      // 修复 2:表头别名。旧实现认不出「请求方法」「接口」→ 整表被跳过,该行漏判
      name: '表头别名「请求方法 / 接口」→ 仍识别为接口表并按 A 判出 STALE',
      doc: [
        '# 八、夹具服务',
        '',
        '| # | 请求方法 | 接口 | 状态 | 来源 |',
        '|---|---|---|---|---|',
        '| PRD-9 | GET | `/prod/seckill/activities` | **本期新增**（契约无） | 本项目新增 |',
      ].join('\n'),
      contracts: fixtureContracts({ prod: [['GET', '/prod/seckill/activities', 10]] }),
      expected: 'A=1[PRD-9 GET /prod/seckill/activities] B=0[-] O=0 T=0 P=0 F=1 S=0',
    },
    {
      // 旧用例名不副实:断言是 T=1,而缺方法列本身就会整表跳过,删掉 pathLoose 升格它也照样过。
      // 现在钉住「升格后跳过原因只报缺方法」这一可观测差异:若恢复 `&& map.method >= 0`(死条件)则会报「方法、路径」。
      name: '缺方法列的泛列名表 → 仍整表跳过,跳过原因只报「方法」(路径列已识别,不冤报缺路径)',
      doc: [
        '# 十、页面映射',
        '',
        '| # | 接口 | 状态 |',
        '|---|---|---|',
        '| 1 | `/prod/items` | **本期新增**（契约无） |',
      ].join('\n'),
      contracts: fixtureContracts({ prod: [['GET', '/prod/items', 10]] }),
      check: summarizeWithLack,
      expected: 'A=0[-] B=0[-] O=0 T=1 P=0 F=0 S=1 跳过原因=方法',
    },
  ]
}

/**
 * 递归删除目录(自清理用)。
 * 为什么不用 fs.rmSync({recursive:true}):本机实测在某些 %TEMP% 路径下它会「返回成功但一个都没删」
 * (Windows + 该目录形态),删除结果无法核对。这里逐项 unlinkSync / rmdirSync,删完可校验。
 */
function removeTree(dir) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) removeTree(abs)
    else {
      try {
        fs.unlinkSync(abs)
      } catch {
        /* 单个文件删不掉不影响其余项的清理 */
      }
    }
  }
  try {
    fs.rmdirSync(dir)
  } catch {
    /* 同上 */
  }
}

/**
 * %TEMP% 临时目录夹具:造一个最小仓库,用 --root 真跑一遍 run(),必须 exit 1(A/B 各一条),
 * 跑完删掉目录(自清理)。
 */
function selfTestTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-doc-contract-status-'))
  let cleaned = false
  let exitCode = null
  let text = ''
  let error = null
  try {
    fs.mkdirSync(path.join(dir, 'docs', 'api'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'services', 'prod', 'docs'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, DOC_REL),
      [
        '# 八、临时夹具',
        '',
        '| # | 方法 | 路径 | 用途 | 状态 | 来源 |',
        '|---|---|---|---|---|---|',
        '| PRD-9 | GET | `/prod/items` | 列表 | **本期新增**（契约无） | 新增 |',
        '| TRD-9 | POST | `/trade/orders/{orderId}/pay` | 支付 | **本期新增**（契约已定） | 新增 |',
      ].join('\n') + '\n',
      'utf8',
    )
    fs.writeFileSync(
      path.join(dir, 'services', 'prod', 'docs', 'openapi.yaml'),
      [
        'openapi: 3.0.3',
        'info:',
        '  title: PROD 夹具',
        '  version: 0.0.1',
        'paths:',
        '  /prod/items:',
        '    get:',
        '      summary: 列表',
        '      responses:',
        "        '200':",
        '          description: ok',
      ].join('\n') + '\n',
      'utf8',
    )
    exitCode = run(['--root', dir], { out: (s) => { text += s } })
  } catch (e) {
    error = e
  } finally {
    removeTree(dir)
    cleaned = !fs.existsSync(dir)
  }
  const stale = (text.match(/^ {2}STALE /gm) || []).length
  const missing = (text.match(/^ {2}MISSING-CONTRACT /gm) || []).length
  return {
    name: '--root 最小夹具仓库 → exit 1(反向自证,不是永远绿)',
    expected: 'exit=1 stale=1 missing=1 清理=是',
    actual:
      (error ? '抛错:' + (error.message || error) + ' ' : '') +
      'exit=' + exitCode + ' stale=' + stale + ' missing=' + missing + ' 清理=' + (cleaned ? '是' : '否'),
    ok: !error && exitCode === 1 && stale === 1 && missing === 1 && cleaned,
    detail: error ? text : '',
  }
}

/**
 * %TEMP% 临时目录夹具(修复 3 反向自证):服务目录存在但 docs/openapi.yaml 缺失。
 * 严格模式(默认)必须 FAIL 且 exit 1;--allow-missing-contract 必须只记 SKIP 且 exit 0。
 * 跑完删掉目录(自清理)。
 */
function selfTestTempMissingYaml() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-doc-contract-miss-'))
  let cleaned = false
  let strictExit = null
  let lenientExit = null
  let strictText = ''
  let lenientText = ''
  let error = null
  try {
    fs.mkdirSync(path.join(dir, 'docs', 'api'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'services', 'prod', 'docs'), { recursive: true })
    // trade 目录存在、docs/ 也在,但故意不写 openapi.yaml → 严格模式必须报 MISSING-CONTRACT-FILE
    fs.mkdirSync(path.join(dir, 'services', 'trade', 'docs'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, DOC_REL),
      [
        '# 八、临时夹具(契约缺失反向自证)',
        '',
        '| # | 方法 | 路径 | 状态 |',
        '|---|---|---|---|',
        '| PRD-1 | GET | `/prod/items` | 沿用 |',
      ].join('\n') + '\n',
      'utf8',
    )
    fs.writeFileSync(
      path.join(dir, 'services', 'prod', 'docs', 'openapi.yaml'),
      [
        'openapi: 3.0.3',
        'info:',
        '  title: PROD 夹具',
        '  version: 0.0.1',
        'paths:',
        '  /prod/items:',
        '    get:',
        '      summary: 列表',
        '      responses:',
        "        '200':",
        '          description: ok',
      ].join('\n') + '\n',
      'utf8',
    )
    strictExit = run(['--root', dir], { out: (s) => { strictText += s } })
    lenientExit = run(['--root', dir, '--allow-missing-contract'], { out: (s) => { lenientText += s } })
  } catch (e) {
    error = e
  } finally {
    removeTree(dir)
    cleaned = !fs.existsSync(dir)
  }
  const strictHit = (strictText.match(/^ {2}MISSING-CONTRACT-FILE services\/trade\/docs\/openapi\.yaml /gm) || []).length
  const lenientSkips = (lenientText.match(/SKIP 契约缺失 services\/trade\/docs\/openapi\.yaml/g) || []).length
  return {
    name: '契约缺失反向自证:严格模式 exit 1(MISSING-CONTRACT-FILE),--allow-missing-contract 放宽 exit 0',
    expected: '严格 exit=1 缺失行=1 放宽 exit=0 SKIP=1 清理=是',
    actual:
      (error ? '抛错:' + (error.message || error) + ' ' : '') +
      '严格 exit=' + strictExit + ' 缺失行=' + strictHit +
      ' 放宽 exit=' + lenientExit + ' SKIP=' + lenientSkips + ' 清理=' + (cleaned ? '是' : '否'),
    ok: !error && strictExit === 1 && strictHit === 1 && lenientExit === 0 && lenientSkips === 1 && cleaned,
    detail: error ? strictText + lenientText : '',
  }
}

/**
 * %TEMP% 临时目录夹具(流式 path item 反向自证):`  /prod/items: {get: {...}}` 不是块式写法,
 * 必须抛 FatalError(CLI 退出码 2),不能静默解析成 0 个 operation。跑完删掉目录(自清理)。
 */
function selfTestTempFlowPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-doc-contract-flow-'))
  let cleaned = false
  let actual = ''
  let error = null
  try {
    fs.mkdirSync(path.join(dir, 'docs', 'api'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'services', 'prod', 'docs'), { recursive: true })
    fs.writeFileSync(
      path.join(dir, DOC_REL),
      [
        '# 八、临时夹具(流式 path item)',
        '',
        '| # | 方法 | 路径 | 状态 |',
        '|---|---|---|---|',
        '| PRD-1 | GET | `/prod/items` | 沿用 |',
      ].join('\n') + '\n',
      'utf8',
    )
    fs.writeFileSync(
      path.join(dir, 'services', 'prod', 'docs', 'openapi.yaml'),
      [
        'openapi: 3.0.3',
        'info:',
        '  title: PROD 夹具',
        '  version: 0.0.1',
        'paths:',
        "  /prod/items: {get: {summary: 列表, responses: {'200': {description: ok}}}}",
      ].join('\n') + '\n',
      'utf8',
    )
    try {
      run(['--root', dir], { out: () => {} })
      actual = 'exit=0(未抛错,静默 0 op)'
    } catch (e) {
      // 期望的 FatalError 不算夹具失败,只记结果;夹具本身出错由外层 catch 记 error
      actual =
        e instanceof FatalError
          ? 'FatalError(CLI exit 2)'
          : '其它错误:' + (e && e.message ? e.message : String(e))
    }
  } catch (e) {
    error = e
    actual = '夹具构造抛错:' + (e && e.message ? e.message : String(e))
  } finally {
    removeTree(dir)
    cleaned = !fs.existsSync(dir)
  }
  return {
    name: '流式 path item(`/x: {get: {...}}`)→ FatalError(exit 2),不静默 0 op',
    expected: 'FatalError(CLI exit 2) 清理=是',
    actual: actual + ' 清理=' + (cleaned ? '是' : '否'),
    ok: !error && actual.startsWith('FatalError') && cleaned,
    detail: '',
  }
}

/** 自检入口:内存夹具逐例比对期望/实际,全对 exit 0,任一不符 exit 1。 */
function runSelfTest(write) {
  const out = []
  const results = []
  const pushResult = (item, detail) => {
    results.push(item)
    out.push('  [' + results.length + '] ' + item.name)
    out.push('      期望 ' + item.expected)
    out.push('      实际 ' + item.actual + '  ' + (item.ok ? '✓' : '✗ 不符'))
    if (!item.ok && detail) out.push('      ---- --root 运行的输出 ----\n' + detail.trimEnd())
  }
  out.push('自检:内存夹具(不写盘)')
  for (const testCase of buildSelfTestCases()) {
    let actual
    try {
      actual = testCase.check ? testCase.check(testCase) : summarize(evaluate(testCase.doc, testCase.contracts))
    } catch (error) {
      actual = '抛错:' + (error && error.message ? error.message : String(error))
    }
    const ok = actual === testCase.expected
    pushResult({ name: testCase.name, expected: testCase.expected, actual, ok }, actual)
  }
  out.push('自检:临时目录夹具(%TEMP%,自清理)')
  for (const temp of [selfTestTempRepo(), selfTestTempMissingYaml(), selfTestTempFlowPath()]) {
    pushResult(temp, temp.detail)
  }

  const failed = results.filter((r) => !r.ok)
  out.push('')
  out.push('自检结果:' + (results.length - failed.length) + '/' + results.length + ' 通过' +
    (failed.length === 0 ? '' : ';不符:' + failed.map((r) => r.name).join(';')))
  write(out.join('\n') + '\n')
  return failed.length === 0 ? 0 : 1
}

/** 仅在被直接执行时跑主流程(被 import 时只暴露纯函数,便于自检)。 */
const invokedDirectly =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) {
  try {
    process.exit(run(process.argv.slice(2)))
  } catch (error) {
    const message = error && error.message ? error.message : String(error)
    if (error instanceof UsageError) {
      process.stderr.write('错误:' + message + '\n' + USAGE + '\n')
    } else {
      process.stderr.write('错误:检查执行失败:' + message + '\n')
    }
    process.exit(2)
  }
}