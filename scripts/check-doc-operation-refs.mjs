#!/usr/bin/env node
/**
 * 页面文档 operation 引用校验器 —— apps/miniprogram/docs/**\/*.md 里出现的 `METHOD /服务/路径`
 * 引用，必须能在 services/<svc>/docs/openapi.yaml 的 paths 中找到来源。
 * 规范依据:openspec/changes/add-ecommerce-contract/specs/contract-conformance/spec.md
 *   「Requirement: 页面文档引用的 operation 必须有契约来源」的三个 Scenario;
 * 口径来源:同变更 design.md D7;任务出处:同变更 tasks.md 4.2。
 *
 * 为什么还要一个门禁
 *   既有 scripts/check-doc-contract-status.mjs 只校验状态列的 A、B 两向(契约已有但文档标「契约无」/
 *   文档标「已定」但契约没有)。「文档写了、契约也没有」这一格两侧都自认缺失,不在它覆盖内,
 *   本脚本补的正是这一格。这类缺口漏到实现期,前端会照着文档去调一个不存在的接口,联调时才炸。
 *
 * 扫描范围(design D7,不得扩大)
 *   只扫 apps/miniprogram/docs/**\/*.md。**不扫** docs/api/04-接口文档.md —— 那份文档含内部接口与
 *   已废弃行,按本口径会大面积误红,把真差异淹掉(design D7 明写)。目录不存在按环境错误 exit 2:
 *   扫了个不存在的目录还给绿灯,就是门禁假绿。
 *   目录存在但**一个 .md 都没扫到**同样按环境错误 exit 2(夹具已实证):0 个文件时脚本没有校验过
 *   任何引用,报「0 条缺失」是假绿。子目录 readdir 失败也不静默 continue,打一条可见的
 *   `SKIP <路径> <原因>` 并计入汇总的 SKIP —— 目录被清空 / 子目录不可读都不该悄悄变绿。
 *
 * 比对口径(design D7 + 本变更实施裁决 R1)
 *   - 抽取:文本中形如 `GET|POST|PUT|PATCH|DELETE /服务/路径` 的引用(正文、表格单元格、反引号内都算)。
 *     路径到空白 / 反引号 / 竖线 / 括号 / 引号 / 中文标点 / 箭头为止 —— 这些字符不会出现在契约路径里。
 *     query 串(`?` 之后)与锚点(`#` 之后)忽略:文档写 `GET /cred/redblack?page=1` 与契约的
 *     `/cred/redblack` 是同一个 operation。
 *   - ★ R1 模板变量归一:两侧都把 `{xxx}` 归一成 `{}` 再比。
 *     design D7 写的是「按字面」,但真实仓库里不可执行:apps/miniprogram/docs/01-页面清单与路由.md:116
 *     写 `POST /trade/orders/{id}/review`,契约写 `/trade/orders/{orderId}/review`,字面比会误红。
 *     归一后仍能抓住「路径不存在」这一真实缺陷(整段缺失 / 段名拼错 / 服务前缀错),因为这些差异
 *     都不在模板段上。该偏差已回写进 openspec/changes/add-ecommerce-contract/design.md D7 的 R1 裁决。
 *   - 大小写:method 统一大写,path 统一小写(D7 允许忽略大小写差异)。
 *   - 末尾斜杠与重复斜杠归一:`/acc/me/` 与 `/acc/me`、`//acc//me` 都视为同一条。
 *   - 服务前缀 = 路径第一段(`/prod/items` → prod),只认该服务的 services/<svc>/docs/openapi.yaml。
 *   - 契约来源只认顶层 `paths:` 块;`x-external-interfaces` 里的条目**不算**(前端不该调内部接口),
 *     所以本脚本不扫那一段。服务目录或契约文件不存在时报「服务无契约」(R4),不静默跳过。
 *   - 一条 path 有多个 method 时各算一条 operation;比对键 = `<METHOD> <归一化 path>`。
 *
 * 抽取边界(G5:以下写法不在覆盖范围,「0 条引用」不等于「文档没有接口引用」)
 *   抽取只认「方法 + 路径写在同一格 / 同一行」的连写,正文、表格单元格、反引号内都算:
 *     覆盖:`| P-04 | GET /prod/items/{itemId}/reviews | 已定 |`、正文里的 ``GET /prod/items``。
 *   不覆盖:方法一列、路径另一列(或方法一行、路径下一行),例如
 *     `| GET | /prod/items |` —— 中间隔了表格竖线,正则按「方法 + 空白 + /路径」连写抽取,抽不到。
 *     这类文档即使含接口引用也会被算成 0 条引用,门禁给绿灯;要纳入校验必须改写成同一格连写。
 *   同理,路径前带其它前缀(`接口 GET /prod/x`)仍能抽到(方法前只要求词边界),但
 *   `GET:` / `method=GET` 这类非连写形式不在覆盖内。已知边界,如实记录,不在本脚本内猜。
 *
 * 契约侧解析(与 check-contract-drift.mjs 同口径,刻意复用同一套扫描规则)
 *   先把块标量正文(description/summary 的 | > 正文)抹成空行,再按缩进扫:顶层 `paths:` →
 *   缩进 2 的 /path: 键 → 该 path item 首个子键缩进处的 method 键。这样 description 正文里出现的
 *   `/acc/...`、`get:` 不会被当成 path / method。零第三方依赖,不引 YAML 库(本仓零依赖约束)。
 *   只支持块式写法:`paths: {}` / `paths: []` 这类非块式写法**显式报错**(exit 2),而不是静默解析出
 *   0 条 —— 静默少解析会让门禁假绿,比报错更糟。
 *
 * 退出码
 *   0 = 无缺失(可含 SKIP;--report 把「有缺失」的 exit 1 软化为 0)
 *   1 = 有缺失(引用零命中 / 引用的服务无契约),提交应被阻断
 *   2 = 用法或环境错误(未知参数、--root 不存在、扫描范围内 0 个 .md、契约读不到、paths 非块式);
 *       --report 不软化本类错误,仍 exit 2
 *
 * 用法:node scripts/check-doc-operation-refs.mjs [--json] [--report] [--root <dir>]
 *   --json       机器可读输出(problems 数组含 {file,line,method,path,reason}),退出码同上
 *   --report     只报告不阻断:照常输出缺失清单,把「有缺失」的 exit 1 软化为 0;
 *                用法/环境错误(含扫描范围内 0 个 .md、paths 非块式、--root 不存在、未知参数)仍 exit 2
 *   --root <p>   仓库根,默认 process.cwd()(便于在临时夹具上自测)
 *   --help       打印本说明
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

/** 扫描范围(design D7:只扫小程序文档)。 */
const SCAN_DIR = 'apps/miniprogram/docs'
/** 明确不扫的文档(design D7:含内部接口与已废弃行;仓库相对路径,存在时打印一行说明)。 */
const OUT_OF_SCOPE = ['docs/api/04-接口文档.md']
/** 契约侧根目录与服务契约文件名。 */
const SERVICES_DIR = 'services'
const OPENAPI_NAME = 'openapi.yaml'
/** 遍历 md 时跳过的目录:构建产物、依赖、临时区、VCS(与既有脚本同集合)。 */
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.tmp', '.hg', '.svn', '.idea', '.vscode',
  'dist', 'build', 'out', 'target', 'coverage', '.venv', 'venv',
  '__pycache__', '.mypy_cache', '.pytest_cache', '.gradle', '.next', '.cache',
])
/** 抽取方法(任务书口径,5 种);其余 HTTP 方法抽出来单独记 SKIP,不做「看不见的排除」。 */
const IN_SCOPE_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const OTHER_METHODS = ['HEAD', 'OPTIONS', 'TRACE']
const ALL_METHODS = [...IN_SCOPE_METHODS, ...OTHER_METHODS]
/** 契约侧 method 集合(OpenAPI 3.0 Path Item 字段),统一小写。 */
const METHOD_SET = new Set(ALL_METHODS.map((m) => m.toLowerCase()))
/**
 * 引用抽取正则:方法 + 空白 + /路径。
 * 路径字符集 = 除「空白 / 反引号 / 引号 / 竖线与尖括号 / 方括号圆括号 / 中文标点 / 箭头 / *」以外的一切;
 * `{` `}` 必须允许(路径模板段 `{itemId}` 是路径的一部分)。
 * 这样 markdown 加粗星号、表格分隔 `|`、中文顿号 `、`、反引号收尾都不会被吞进路径。
 */
const REF_RE = new RegExp(
  '\\b(' + ALL_METHODS.join('|') + ')\\s+(/[^\\s`"\'|()<>[\\]（）【】「」『』，。；：、→*]*)',
  'gi',
)
const USAGE = [
  '用法:node scripts/check-doc-operation-refs.mjs [--json] [--report] [--root <dir>]',
  '  --json       机器可读输出(problems 数组含 {file,line,method,path,reason})',
  '  --report     只报告不阻断(引用缺失仍打印清单但 exit 0;用法/环境错误仍 exit 2)',
  '  --root <p>   仓库根,默认 process.cwd()',
  '  --help       打印本说明',
  '口径:只扫 ' + SCAN_DIR + '/**/*.md(不扫 docs/api/04-接口文档.md);',
  '      引用形如 `GET /服务/路径`,忽略 query 串;两侧都把 {xxx} 归一为 {} 再按方法 + 路径比对;',
  '      服务前缀 = 路径第一段,对应 services/<svc>/docs/' + OPENAPI_NAME + ' 的顶层 paths。',
  '退出码:0 无缺失;1 有缺失(--report 时为 0);2 用法或环境错误(不因 --report 软化)',
].join('\n')

/**
 * 用法/环境错误:参数不对、--root 或目录不存在、契约读不到、契约 paths 非块式。
 * 一律 exit 2 —— 检查本身没跑成,不能给出「通过」的结论。
 */
class FatalError extends Error {}

// ── 通用工具 ─────────────────────────────────────────────────────────────────
const toPosix = (p) => p.split(path.sep).join('/')
const relOf = (root, abs) => toPosix(path.relative(root, abs))
/** 读文本:统一换行、去 BOM(与既有脚本一致)。 */
function readText(abs) {
  const t = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t
}
/** 行首空格数(tab 按 2 空格计)。 */
const indentWidth = (line) => {
  let n = 0
  while (n < line.length && (line[n] === ' ' || line[n] === '\t')) n += line[n] === '\t' ? 2 : 1
  return n
}

/**
 * 归一化路径 —— 两侧(文档引用与契约 paths)走**同一函数**,保证口径同源。
 * ① 去掉 query 串与锚点;② `{xxx}` → `{}`(R1:模板变量名不参与比对);
 * ③ 折叠重复斜杠;④ 去掉末尾斜杠;⑤ 统一小写(D7 允许忽略大小写)。
 * @param {string} raw
 * @returns {string}
 */
export function normalizePath(raw) {
  let p = String(raw).trim()
  const cut = p.search(/[?#]/)
  if (cut >= 0) p = p.slice(0, cut)
  p = p.replace(/\{[^/{}]+\}/g, '{}')
  p = p.replace(/\/{2,}/g, '/')
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1)
  return p.toLowerCase()
}

/** 比对键:`<METHOD> <归一化 path>`,method 大写、path 小写。 */
export function opKey(method, rawPath) {
  return String(method).toUpperCase() + ' ' + normalizePath(rawPath)
}

/** 路径段(去掉开头斜杠后的非空段)。 */
const segmentsOf = (normalized) => normalized.split('/').filter((s) => s !== '')

/**
 * 抽取一行文本里的全部引用。
 * 行内同一条 (method, 原始路径) 只保留一次:同一格里重复写两遍不算两条引用。
 * @returns {Array<{method:string, raw:string}>}
 */
export function extractRefs(line) {
  const out = []
  const seen = new Set()
  REF_RE.lastIndex = 0
  let m
  while ((m = REF_RE.exec(line)) !== null) {
    const method = m[1].toUpperCase()
    // 收尾标点再削一刀:正则已排除大部分,这里兜住 `GET /acc/me.` 这类行尾句号
    const raw = m[2].replace(/[.,;:!?]+$/, '')
    if (raw.length <= 1) continue
    const key = method + ' ' + raw
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ method, raw })
  }
  return out
}

// ── 契约:块式 YAML 的 paths → operation 扫描 ─────────────────────────────────
/** 块标量起始行:`description: |` / `summary: >-` / `- |2` 等(值以 | 或 > 结尾)。 */
const BLOCK_SCALAR_RE = /(?:^|[:\s])[|>][+-]?\d*$/

/**
 * 把块标量(description/summary 里的多行正文)内容行抹成空行,行号与缩进结构不变。
 * 目的:正文里可能出现缩进更深的 `/acc/auth/login`、`get:` 等文本,不抹掉会被缩进扫描当成
 * path / method。抹成空行而不是删除,保证报错行号仍对得上原文件。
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
    // 注释行不是标量头(避免 `# foo: |` 这种注释把后面正文全抹掉)
    if (trimmed !== '' && !trimmed.startsWith('#') && BLOCK_SCALAR_RE.test(trimmed)) {
      bodyIndent = indentWidth(raw)
    }
  }
  return out
}

/**
 * 解析一份块式 openapi.yaml 的顶层 paths → operation 键集合。
 * 只认这一层结构:顶层 `paths:` → 缩进 pathIndent 的 `/xxx:` → path item 首个子键缩进处的
 * HTTP method 键。其余键(parameters/summary/servers/$ref/x-*)跳过。
 * @returns {Set<string>} 归一化后的 `<METHOD> <path>` 键集合
 */
export function parseContractPaths(absPath, relPath) {
  let text
  try {
    text = readText(absPath)
  } catch (error) {
    throw new FatalError(
      '读取契约失败:' + relPath + ' (' + (error instanceof Error ? error.message : String(error)) + ')',
    )
  }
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
      // 顶层 `paths:` 必须换行接块,否则不猜(见文件头「契约侧解析」)
      if (/^paths\s*:/.test(raw)) {
        if (/^paths\s*:\s*(?:#.*)?$/.test(raw)) {
          inPaths = true
          continue
        }
        throw new FatalError(
          'paths 不是块式写法(只支持 "paths:" 换行后缩进的块式 YAML):' +
            relPath + ' 第 ' + (i + 1) + ' 行:' + trimmed,
        )
      }
      continue
    }
    // 顶层出现下一个键 = paths 块结束
    if (indent === 0) break
    if (pathIndent < 0) pathIndent = indent

    if (indent === pathIndent) {
      // path 键:`/acc/captcha:` 或 `"/acc/captcha":`(可带行尾注释)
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
      // parameters / $ref / servers / summary:不是 operation,忽略
    }
  }

  if (!inPaths) {
    throw new FatalError('未找到顶层 paths: 块(不是合法 OpenAPI 结构,或文件为空):' + relPath)
  }
  if (keys.size === 0) {
    // 空 paths 块同样是「无法比对」:不能拿 0 个 operation 去判所有引用缺失(假红),也不能放过(假绿)
    throw new FatalError(
      '顶层 paths: 块内没有任何 path + method 组合(空契约不能作为比对来源):' + relPath,
    )
  }
  return keys
}

// ── 扫描 md ──────────────────────────────────────────────────────────────────
/**
 * 递归收集 dir 下的 .md(跳过 SKIP_DIRS)。
 * 目录读不到不崩掉整次检查,但 MUST 记进 unreadable:调用方据此打可见 SKIP 并计入汇总。
 * 静默 continue 会让「子目录被删 / 不可读」变成假绿(那条分支下的引用一条都没校验却给绿灯)。
 * @param {string} root
 * @param {Array<{dir:string, reason:string}>} [unreadable] readdir 失败的目录收集处
 */
export function collectMarkdown(root, unreadable = []) {
  const out = []
  const stack = [root]
  while (stack.length > 0) {
    const cur = stack.pop()
    let entries
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true })
    } catch (error) {
      unreadable.push({
        dir: cur,
        reason: error instanceof Error ? error.message : String(error),
      })
      continue
    }
    for (const entry of entries) {
      const abs = path.join(cur, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        stack.push(abs)
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        out.push(abs)
      }
    }
  }
  return out.sort()
}

// ── 参数 ─────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const opts = { json: false, report: false, root: process.cwd(), help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--json') opts.json = true
    else if (arg === '--report') opts.report = true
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
  const scanDir = path.join(root, SCAN_DIR)
  if (!fs.existsSync(scanDir) || !fs.statSync(scanDir).isDirectory()) {
    throw new FatalError('仓库内没有待扫目录 ' + SCAN_DIR + ':' + scanDir)
  }

  const unreadableDirs = []
  const mdFiles = collectMarkdown(scanDir, unreadableDirs)
  // 0 个 .md = 门禁没有校验过任何引用(夹具已实证会假绿):按环境错误 exit 2,不报「0 条缺失」。
  if (mdFiles.length === 0) {
    const message =
      '扫描范围内没有任何 .md:' +
      relOf(root, scanDir) +
      '(即 ' +
      SCAN_DIR +
      '/**/*.md),门禁没有实际校验任何引用,按「检查未跑成」处理(exit 2),' +
      '而不是报「0 条缺失」的假绿' +
      (unreadableDirs.length > 0
        ? ';其中 ' +
          unreadableDirs.length +
          ' 个目录读不到:' +
          unreadableDirs.map((e) => relOf(root, e.dir)).join('、')
        : '')
    if (opts.json) {
      const payload = {
        tool: 'check-doc-operation-refs',
        root,
        scope: SCAN_DIR + '/**/*.md',
        outOfScope: OUT_OF_SCOPE,
        ok: false,
        reason: 'no-markdown',
        error: message,
        summary: { pass: 0, fail: 0, skip: 0, files: 0, refs: 0, services: [] },
        refs: [],
        problems: [],
        skipped: [],
      }
      process.stdout.write(JSON.stringify(payload, null, 2) + '\n')
      return 2
    }
    throw new FatalError(message)
  }
  const results = []
  /** readdir 失败的目录(不计入「抽出 N 条引用」,但计入 SKIP 汇总并打印)。 */
  const dirSkips = []
  /** 服务前缀 → { pass, fail, ops }(ops = 该服务契约 operation 数;无契约时为 null)。 */
  const serviceStats = new Map()
  const contractCache = new Map()
  let pass = 0
  let fail = 0
  let skip = 0

  // 目录 readdir 失败:可见 SKIP + 计入汇总,不静默 continue(那一层下的引用等于没校验,静默就是假绿)。
  for (const entry of unreadableDirs) {
    const rel = relOf(root, entry.dir)
    skip += 1
    process.stderr.write('SKIP ' + rel + ' ' + entry.reason + '\n')
    dirSkips.push({
      file: rel,
      line: 0,
      method: null,
      path: null,
      service: null,
      normalized: null,
      status: 'SKIP',
      reason: 'unreadable-dir',
      detail: '目录读不到:' + entry.reason,
    })
  }

  /** 取某服务的契约 operation 键集合;服务无契约按 R4 报出来,不静默跳过。 */
  const contractOf = (svc) => {
    if (contractCache.has(svc)) return contractCache.get(svc)
    const rel = SERVICES_DIR + '/' + svc + '/docs/' + OPENAPI_NAME
    const abs = path.join(root, SERVICES_DIR, svc, 'docs', OPENAPI_NAME)
    let entry
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      entry = { ok: false, rel, keys: null }
    } else {
      // 结构错误在这里抛 FatalError → exit 2(检查没跑成,不能给绿灯)
      entry = { ok: true, rel, keys: parseContractPaths(abs, rel) }
    }
    contractCache.set(svc, entry)
    return entry
  }

  const statOf = (svc) => {
    if (!serviceStats.has(svc)) {
      const contract = contractOf(svc)
      serviceStats.set(svc, { pass: 0, fail: 0, ops: contract.ok ? contract.keys.size : null })
    }
    return serviceStats.get(svc)
  }

  for (const abs of mdFiles) {
    const rel = relOf(root, abs)
    let text
    try {
      text = readText(abs)
    } catch (error) {
      // 单个文件读不到:记一条可见 SKIP,不因它崩掉整次检查(但也不当通过)
      skip += 1
      results.push({
        file: rel,
        line: 0,
        method: null,
        path: null,
        service: null,
        normalized: null,
        status: 'SKIP',
        reason: 'unreadable',
        detail: '文件读不到:' + (error instanceof Error ? error.message : String(error)),
      })
      continue
    }
    const lines = text.split('\n')
    for (let i = 0; i < lines.length; i += 1) {
      for (const ref of extractRefs(lines[i])) {
        const normalized = normalizePath(ref.raw)
        const segs = segmentsOf(normalized)
        const svc = segs.length > 0 ? segs[0] : null
        const record = {
          file: rel,
          line: i + 1,
          method: ref.method,
          path: ref.raw,
          service: svc,
          normalized,
          status: 'PASS',
          reason: null,
          detail: '',
        }
        if (!IN_SCOPE_METHODS.includes(ref.method)) {
          // 口径只覆盖 5 种方法;其余方法显式 SKIP 并打印,不静默丢
          record.status = 'SKIP'
          record.reason = 'method-out-of-scope'
          record.detail = ref.method + ' 不在本门禁覆盖的 5 种方法内(只查 GET/POST/PUT/PATCH/DELETE)'
          skip += 1
        } else if (segs.length < 2) {
          // 只有服务前缀(如 `POST /trade`):没有可比的路径段,无法判定
          record.status = 'SKIP'
          record.reason = 'path-too-short'
          record.detail = '引用只有服务前缀,没有可比的路径段(归一化后 ' + normalized + ')'
          skip += 1
        } else {
          const contract = contractOf(svc)
          const stat = statOf(svc)
          const key = opKey(ref.method, ref.raw)
          if (!contract.ok) {
            record.status = 'FAIL'
            record.reason = 'service-no-contract'
            record.detail = '服务无契约:' + contract.rel + ' 不存在(契约缺口必须先入契约,页面文档方可引用)'
            fail += 1
            stat.fail += 1
          } else if (contract.keys.has(key)) {
            pass += 1
            stat.pass += 1
          } else {
            record.status = 'FAIL'
            record.reason = 'missing-operation'
            record.detail = '契约 ' + contract.rel + ' 的 paths 中零命中(归一化后 ' + key + ')'
            fail += 1
            stat.fail += 1
          }
        }
        results.push(record)
      }
    }
  }

  const problems = results.filter((r) => r.status === 'FAIL')
  const skipped = [...dirSkips, ...results.filter((r) => r.status === 'SKIP')]
  const exitCode = fail > 0 && !opts.report ? 1 : 0

  // ── JSON 模式:只输出 JSON,便于 --json | jq 与测试断言 ─────────────────────
  if (opts.json) {
    const payload = {
      tool: 'check-doc-operation-refs',
      root,
      scope: SCAN_DIR + '/**/*.md',
      outOfScope: OUT_OF_SCOPE,
      ok: fail === 0,
      summary: {
        pass,
        fail,
        skip,
        files: mdFiles.length,
        refs: results.length,
        services: [...serviceStats.keys()].sort(),
      },
      refs: results,
      // 缺失清单:spec 要求的 {文档位置 / 引用 / 缺失路径} 三栏在此展开为 file+line / path / detail
      problems: problems.map((r) => ({
        file: r.file,
        line: r.line,
        method: r.method,
        path: r.path,
        reason: r.reason,
        normalized: r.normalized,
        service: r.service,
        detail: r.detail,
      })),
      skipped,
    }
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n')
    return exitCode
  }

  // ── 人类可读输出 ───────────────────────────────────────────────────────────
  const out = []
  out.push('页面文档 operation 引用检查:' + SCAN_DIR + '/**/*.md → ' + SERVICES_DIR + '/<svc>/docs/' + OPENAPI_NAME)
  out.push('  仓库根:' + root)
  out.push('  扫描 ' + mdFiles.length + ' 个 md,抽出 ' + results.length + ' 条引用,涉及服务 ' +
    serviceStats.size + ' 个:' + [...serviceStats.keys()].sort().join('、'))
  out.push('  比对键:<METHOD> <归一化 path>;两侧都把 {xxx} 归一为 {},忽略 query 串 / 末尾斜杠 / 大小写')
  out.push('  作用域:不扫 ' + OUT_OF_SCOPE.join('、') + '(design D7:含内部接口与已废弃行,误报率高)')
  out.push('')
  for (const svc of [...serviceStats.keys()].sort()) {
    const stat = serviceStats.get(svc)
    out.push(
      '  ' + svc + ': ' + stat.pass + '/' + (stat.pass + stat.fail) + ' 命中' +
        (stat.ops === null ? '(服务无契约)' : '(契约 ' + stat.ops + ' 个 operation)'),
    )
  }
  if (skipped.length > 0) {
    out.push('')
    out.push('SKIP(' + skipped.length + ' 条,不计入缺失但可见):')
    for (const r of skipped) {
      out.push('  ' + r.file + (r.line > 0 ? ':' + r.line : '') + ' | ' + r.reason + ' | ' + r.detail)
    }
  }
  out.push('')
  if (problems.length === 0) {
    out.push('无缺失:每条引用都能在对应服务的 openapi.yaml 顶层 paths 中找到同方法同路径。')
  } else {
    out.push('缺失(文档位置 | 引用 | 缺失路径):')
    out.push('| 文档位置 | 引用 | 缺失路径 |')
    for (const r of problems) {
      out.push('| ' + r.file + ':' + r.line + ' | ' + r.method + ' ' + r.path + ' | ' + r.detail + ' |')
    }
  }
  out.push('')
  out.push('PASS ' + pass + ' / FAIL ' + fail + ' / SKIP ' + skip)
  if (opts.report) out.push('模式:--report(只报告不阻断,退出码 0)')
  process.stdout.write(out.join('\n') + '\n')
  return exitCode
}

/** 仅在被直接执行时跑主流程(被 import 时只暴露纯函数,便于自检)。 */
const invokedDirectly =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) {
  try {
    // 用 exitCode 而不是 process.exit():Windows 管道下 process.exit 可能截断未刷出的 stdout
    process.exitCode = run(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(
      '✗ 检查执行失败:' + (error instanceof Error ? error.message : String(error)) + '\n',
    )
    if (error instanceof FatalError) process.stderr.write(USAGE + '\n')
    process.exitCode = 2
  }
}