#!/usr/bin/env node
/**
 * 派生文档一致性校验器 —— 把 contract-conformance 的「派生文档一致性可机器校验」四项断言做成机械检查。
 * 规则唯一来源:openspec/specs/contract-conformance/spec.md「派生文档一致性可机器校验」与「门禁接入并在提交时阻断」;
 * 任务出处:openspec/changes/establish-runnable-baseline/tasks.md 8.1。
 *
 * 零依赖:只用 node 内置模块 fs / path / process;不引入 YAML 解析库 ——
 * info.version 与 paths 下的 operation 均按行级正则统计(结构固定,不做通用 YAML 解析)。
 *
 * 四条断言(逐条对应 spec):
 *  ① 契约版本:services/<svc>/docs/README.md 声明的「契约版本」== services/<svc>/docs/openapi.yaml 的 info.version。
 *  ② 接口数:README 声明的「接口数」== openapi 的 operation 数(按 method 计,不是 paths 条数)。
 *  ③ 汇总章:docs/接口文档汇总.md 中该服务的小节数 == operation 数;
 *     该文件当前不存在时**整条断言 SKIP**(不判失败、不崩、不写死例外)——见下方「③ 识别口径」。
 *  ④ 编号引用:全仓 .md(跳过 node_modules/.git/.tmp 等构建与临时目录)引用的 E-/P-/C- 编号,
 *     必须在 docs/联调口径/{env,pending,contract}.md 的登记表中存在。
 *
 * operation 计数口径:只数 paths: 块内以 / 开头的路径键之下的 get/post/put/delete/patch/head/options/trace 行;
 * 同一路径有多个 method 时各算一个 operation(所以 operation 数 >= paths 条数)。
 *
 * ④ 的口径说明(避免假阳/假阴):
 *  - 扫描范围 = 全仓 .md 减去历史区 HISTORICAL_DIRS(默认 ['AI_DEV_LOG']):历史区只追加、不改写,
 *    与 docs/联调口径/changelog.md 同性质,其中的编号是历史叙述(实测时故意注入的不存在编号、
 *    评审判据清单条目等),不是当前活引用,故不计入本条断言。排除**可见**:输出固定打印
 *    `SKIP AI_DEV_LOG/（历史日志，不计入编号存在性断言）`,严禁静默跳过。
 *    ⚠ 新增历史区必须显式登记到 HISTORICAL_DIRS,否则新目录里的编号会被按活引用校验而门禁恒红。
 *  - 编号一律按两位数字规范化(E-9 → E-09):登记表编号是零填充的,文档里偶有省零写法,
 *    规范化后按同一编号比对,不会因为少写一个 0 被误判为悬空。
 *  - 已知盲区:E/P/C 前缀在本仓被他处复用(例如 SSOT 决策 C-16),历史区之外这类编号仍会被
 *    如实报为「登记表中不存在」,由文档侧改写或另行登记收口;脚本不替它们开例外。
 *
 * ③ 识别口径(当前 docs/接口文档汇总.md 不存在,故只在该文件出现时生效):
 *    服务小节 = 标题行(# ~ ######)以服务码(大写)开头,紧跟可选分隔符与序号,如
 *    "### ACC-01 ..."、"### DELIVERY-31 ..."、"### **GATEWAY-01** ...";
 *    同一服务被别的服务小节正文提到的标题不计数(只认标题行开头的服务码)。
 *
 * 输出:每条差异一行,三栏「文件 / 声明值 / 实际值」;末行汇总 PASS n / FAIL m / SKIP k。
 * 差异行里的「文件」列带断言标签(契约版本 / 接口数 / 汇总小节 / 编号引用),便于直接定位。
 *
 * 用法:node scripts/check-doc-consistency.mjs [--report] [--root <dir>] [--verbose]
 *   --report  只报告不阻断:打印差异清单但退出码 0(用于先跑出差异、再由文档侧修平)
 *   --root    仓库根,默认 process.cwd()
 *   --verbose 额外打印每个服务读到的机器锚点(README 声明值 / 契约实际值)
 * 退出码:0 无差异(可含 SKIP)/ 1 有差异 / 2 用法或环境错误。
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

/** 服务根目录(相对仓库根)。 */
const SERVICES_DIR = 'services'
/** 契约版本 / 接口数的唯一出处。 */
const README_NAME = 'docs/README.md'
const OPENAPI_NAME = 'docs/openapi.yaml'
/** 第 ③ 条断言的汇总章。 */
const SUMMARY_DOC = 'docs/接口文档汇总.md'
/** 第 ④ 条断言的登记表(唯一权威)。 */
const REGISTRY_FILES = [
  'docs/联调口径/env.md',
  'docs/联调口径/pending.md',
  'docs/联调口径/contract.md',
]
/** 遍历 md 时跳过的目录:构建产物、依赖、临时区、VCS。 */
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.tmp', '.hg', '.svn', '.idea', '.vscode',
  'dist', 'build', 'out', 'target', 'coverage', '.venv', 'venv',
  '__pycache__', '.mypy_cache', '.pytest_cache', '.gradle', '.next', '.cache',
])
/**
 * 历史区(相对仓库根,具名常量):只追加、不改写的历史日志目录,不计入第 ④ 条「编号存在性」断言。
 * 判定依据:与 docs/联调口径/changelog.md 同性质 —— 其中的编号是历史叙述(如实测时故意注入的
 * 不存在编号、评审判据清单条目),不是当前活引用;要求文档侧去改写历史日志等于篡改记录。
 * 排除必须可见:run() 会为每个存在的登记项打印一行 `SKIP <dir>/（历史日志，不计入编号存在性断言）`。
 * ⚠ 新增历史区必须显式登记在此,否则该目录里的编号会被按活引用校验,门禁恒红。
 */
const HISTORICAL_DIRS = ['AI_DEV_LOG']
/** operation 的 method 集合(OpenAPI 3.0 Path Item 字段)。 */
const METHODS = ['get', 'post', 'put', 'delete', 'patch', 'head', 'options', 'trace']
/** README 机器锚点:契约版本与接口数(容忍 markdown 加粗/引号/中英文冒号)。 */
const README_VERSION_RE = /契约版本[^\d]{0,24}(\d+\.\d+\.\d+)/
const README_COUNT_RE = /接口数[^\d]{0,16}(\d+)/
/** 编号引用:字母前缀 + 1~3 位数字(规范化补零后比对)。 */
const REF_RE = /\b(E|P|C)-(\d{1,3})\b/g
const USAGE = [
  '用法:node scripts/check-doc-consistency.mjs [--report] [--root <dir>] [--verbose]',
  '  --report   只报告不阻断(打印差异,退出码 0)',
  '  --root     仓库根,默认 process.cwd()',
  '  --verbose  额外打印各服务的机器锚点与 operation 数',
  '退出码:0 无差异 / 1 有差异 / 2 用法或环境错误',
].join('\n')
class UsageError extends Error {}

// ── 通用工具 ─────────────────────────────────────────────────────────────────
const toPosix = (p) => p.split(path.sep).join('/')
const relOf = (root, abs) => toPosix(path.relative(root, abs))
/** 读文本:统一换行、去 BOM(与既有脚本一致)。 */
function readText(abs) {
  const t = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t
}
const leadingSpaces = (line) => {
  const m = /^(\s*)/.exec(line)
  return m ? m[1].replace(/\t/g, '  ').length : 0
}
/** 去掉 YAML 值上的引号与行尾注释。 */
function cleanYamlValue(raw) {
  let v = String(raw).trim()
  const hash = v.search(/\s#/)
  if (hash >= 0) v = v.slice(0, hash).trim()
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
  return v.trim()
}
/** 版本号按数值段比较:1.2.0 == v1.2.0;同时容忍 1.2 与 1.2.0。 */
function versionKey(text) {
  const m = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(text || ''))
  if (!m) return null
  return [m[1] || '0', m[2] || '0', m[3] || '0'].map((n) => String(Number(n))).join('.')
}

// ── openapi.yaml:info.version 与 operation 数(行级解析,不引 YAML 库)─────────
/** 取 info 块内的 version(找不到返回 null)。 */
export function parseInfoVersion(text) {
  const lines = text.split('\n')
  let infoIndent = -1
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^(\s*)info\s*:\s*$/.exec(lines[i])
    if (!m) continue
    infoIndent = m[1].length
    for (let j = i + 1; j < lines.length; j += 1) {
      const line = lines[j]
      if (line.trim() === '' || /^\s*#/.test(line)) continue
      if (leadingSpaces(line) <= infoIndent) break
      const vm = /^(\s*)version\s*:\s*(.+?)\s*$/.exec(line)
      if (vm && vm[1].length > infoIndent) {
        return { version: cleanYamlValue(vm[2]), line: j + 1 }
      }
    }
    return null
  }
  return null
}
/**
 * paths 块内 operation 清单:返回 [{ path, method, line }]。
 * 只认 paths: 块;块内以 '/' 开头的键为路径,其下(更深的同一层级)的 method 行为 operation。
 */
export function parseOperations(text) {
  const lines = text.split('\n')
  let pathsLine = -1
  let pathsIndent = 0
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^(\s*)paths\s*:\s*(.*)$/.exec(lines[i])
    if (!m) continue
    pathsLine = i
    pathsIndent = m[1].length
    if (m[2].trim() !== '' && !/^[|>]/.test(m[2].trim())) return [] // paths: {} 之类
    break
  }
  if (pathsLine < 0) return []
  const ops = []
  let curPath = null
  let curPathIndent = -1
  let methodIndent = -1
  let pathLevelIndent = -1
  for (let i = pathsLine + 1; i < lines.length; i += 1) {
    const line = lines[i]
    if (line.trim() === '' || /^\s*#/.test(line)) continue
    const indent = leadingSpaces(line)
    if (indent <= pathsIndent) break // 回到 paths 的兄弟节点,块结束
    // 只认以 '/' 开头的键:响应码 '200': 之类也是「键:」形态,不能当成路径
    const pathKey = /^\s*(?:'(\/[^']*)'|"(\/[^"]*)"|(\/[^\s:'"]*))\s*:\s*$/.exec(line)
    if (pathKey) {
      if (pathLevelIndent < 0) pathLevelIndent = indent
      if (indent !== pathLevelIndent) continue // 更深处的 /xxx: 不是 path item
      curPath = pathKey[1] ?? pathKey[2] ?? pathKey[3]
      curPathIndent = indent
      methodIndent = -1
      continue
    }
    if (curPath === null) continue
    const mm = /^\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line)
    if (!mm) continue
    const method = mm[1].toLowerCase()
    if (!METHODS.includes(method)) continue
    if (indent <= curPathIndent) continue
    if (methodIndent < 0) methodIndent = indent
    if (indent !== methodIndent) continue // 更深层的 get: 不是 path item 的 method
    ops.push({ path: curPath, method, line: i + 1 })
  }
  return ops
}

// ── README 机器锚点 ──────────────────────────────────────────────────────────
/** 取 README 的「契约版本」「接口数」声明(含行号);缺失项为 null。 */
export function parseReadmeAnchors(text) {
  const lines = text.split('\n')
  const out = { version: null, versionLine: 0, count: null, countLine: 0 }
  for (let i = 0; i < lines.length; i += 1) {
    if (out.version === null) {
      const m = README_VERSION_RE.exec(lines[i])
      if (m) {
        const at = m.index + m[0].lastIndexOf(m[1])
        const isV = at > 0 && /[vV]/.test(lines[i][at - 1])
        out.version = (isV ? 'v' : '') + m[1]
        out.versionLine = i + 1
      }
    }
    if (out.count === null) {
      const m = README_COUNT_RE.exec(lines[i])
      if (m) {
        out.count = Number(m[1])
        out.countLine = i + 1
      }
    }
    if (out.version !== null && out.count !== null) break
  }
  return out
}

// ── 登记表与全仓编号引用 ─────────────────────────────────────────────────────
/** 登记表编号:表格首列 | E-01 | 与章节标题 ## E-09 都算「已登记」。 */
export function parseRegistryIds(absFiles) {
  const defs = new Set()
  for (const abs of absFiles) {
    const text = readText(abs)
    for (const line of text.split('\n')) {
      const row = /^\|\s*(E|P|C)-(\d{1,3})\s*\|/.exec(line)
      const head = /^#{1,6}\s*(E|P|C)-(\d{1,3})\b/.exec(line)
      const hit = row || head
      if (hit) defs.add(hit[1] + '-' + String(Number(hit[2])).padStart(2, '0'))
    }
  }
  return defs
}
/** 递归收集全仓 .md(跳过 SKIP_DIRS 与历史区 excludeDirs;excludeDirs 为仓库相对路径,如 'AI_DEV_LOG')。 */
export function collectMarkdown(root, excludeDirs = []) {
  const out = []
  const excluded = new Set(excludeDirs.map((d) => toPosix(d).replace(/\/+$/, '')))
  const stack = [root]
  while (stack.length > 0) {
    const cur = stack.pop()
    let entries
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true })
    } catch {
      continue // 无权限等:跳过,不因单个目录崩掉整次检查
    }
    for (const e of entries) {
      const p = path.join(cur, e.name)
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue
        if (excluded.has(toPosix(path.relative(root, p)))) continue // 历史区:不计入编号存在性断言
        stack.push(p)
      } else if (e.isFile() && e.name.endsWith('.md')) {
        out.push(p)
      }
    }
  }
  return out.sort()
}
/** 汇总章里某服务的接口小节数(标题行以服务码开头 + 可选分隔符 + 序号)。 */
export function countSummarySections(text, serviceCode) {
  // 服务码后允许 0~3 个分隔符(* / - / _ / 空格 / ·)再跟序号:"### ACC-01"、"### **ACC 01**"
  const strict = new RegExp('^#{1,6}\\s*(?:\\*\\*|`)?' + serviceCode + '[\\s*\\-_·]{0,3}\\d')
  // 服务码后先跟分隔符再跟序号(若上面没命中),仍要求标题行开头、服务码后不接字母
  const loose = new RegExp('^#{1,6}\\s*(?:\\*\\*|`)?' + serviceCode + '(?![A-Za-z])[^\\d\\n]{1,3}\\d')
  let count = 0
  for (const line of text.split('\n')) {
    if (!/^#{1,6}\s*\S/.test(line)) continue
    if (strict.test(line) || loose.test(line)) count += 1
  }
  return count
}

// ── 参数与主流程 ─────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const opts = { report: false, root: process.cwd(), verbose: false }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--report') opts.report = true
    else if (a === '--verbose' || a === '-v') opts.verbose = true
    else if (a === '--help' || a === '-h') opts.help = true
    else if (a === '--root') {
      const v = argv[i + 1]
      if (!v || v.startsWith('--')) throw new UsageError('--root 需要一个目录参数')
      i += 1
      opts.root = v
    } else throw new UsageError('未知选项:' + a)
  }
  return opts
}

export function run(argv) {
  const opts = parseArgs(argv)
  if (opts.help) {
    process.stdout.write(USAGE + '\n')
    return 0
  }
  const root = path.resolve(opts.root)
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new UsageError('--root 指向的目录不存在:' + root)
  }
  const servicesDir = path.join(root, SERVICES_DIR)
  if (!fs.existsSync(servicesDir)) throw new UsageError('仓库内没有 services/ 目录:' + servicesDir)
  const services = fs.readdirSync(servicesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()

  /** 差异行(三栏)与计数器。 */
  const diffs = []
  const skips = []
  let pass = 0
  let fail = 0
  /** 因汇总章整体缺失而跳过 ③ 的服务数(用于收敛成一条 SKIP)。 */
  let summarySkippedServices = 0
  const addFail = (file, declared, actual) => {
    diffs.push([file, declared, actual])
    fail += 1
  }
  const addPass = () => { pass += 1 }
  const addSkip = (msg) => { skips.push(msg) }

  const facts = []
  const summaryAbs = path.join(root, SUMMARY_DOC)
  const summaryExists = fs.existsSync(summaryAbs)
  const summaryText = summaryExists ? readText(summaryAbs) : null

  for (const svc of services) {
    const readmeAbs = path.join(servicesDir, svc, README_NAME)
    const yamlAbs = path.join(servicesDir, svc, OPENAPI_NAME)
    const readmeRel = relOf(root, readmeAbs)
    const yamlRel = relOf(root, yamlAbs)
    const hasReadme = fs.existsSync(readmeAbs)
    const hasYaml = fs.existsSync(yamlAbs)
    if (!hasReadme && !hasYaml) {
      addSkip(svc + ': 无 ' + README_NAME + ' 与 ' + OPENAPI_NAME + '(不是带契约的业务服务,①②③ 跳过)')
      continue
    }
    let version = null
    let versionLine = 0
    let declaredCount = null
    let declaredCountLine = 0
    let ops = []
    let yamlVersion = null
    let yamlVersionLine = 0
    try {
      if (hasYaml) {
        const text = readText(yamlAbs)
        const info = parseInfoVersion(text)
        yamlVersion = info ? info.version : null
        yamlVersionLine = info ? info.line : 0
        ops = parseOperations(text)
      }
    } catch (e) {
      addFail(yamlRel, '(解析失败)', e.message)
      continue
    }
    if (hasReadme) {
      try {
        const anchors = parseReadmeAnchors(readText(readmeAbs))
        version = anchors.version
        versionLine = anchors.versionLine
        declaredCount = anchors.count
        declaredCountLine = anchors.countLine
      } catch (e) {
        addFail(readmeRel, '(解析失败)', e.message)
        continue
      }
    }

    // ① 契约版本
    if (!hasReadme) {
      addSkip(svc + ': 缺 ' + readmeRel + ',① 契约版本无声明可校验')
    } else if (!hasYaml) {
      addSkip(svc + ': 缺 ' + yamlRel + ',① 契约版本无实际值可校验(README 声明 ' + (version ?? '未声明') + ')')
    } else if (yamlVersion === null) {
      addFail(yamlRel + ' (info.version)', '(缺失)', 'README 期望 ' + (version ?? '未声明'))
    } else if (version === null) {
      addFail(readmeRel + ' (契约版本)', '(未找到「契约版本」声明)', yamlVersion)
    } else if (versionKey(version) !== versionKey(yamlVersion)) {
      addFail(readmeRel + ':' + versionLine + ' (契约版本)', version, yamlVersion)
    } else {
      addPass()
    }

    // ② 接口数
    if (!hasReadme) {
      addSkip(svc + ': 缺 ' + readmeRel + ',② 接口数无声明可校验')
    } else if (!hasYaml) {
      addSkip(svc + ': 缺 ' + yamlRel + ',② 接口数无实际值可校验(README 声明 ' + (declaredCount ?? '未声明') + ')')
    } else if (declaredCount === null) {
      addFail(readmeRel + ' (接口数)', '(未找到「接口数」声明)', String(ops.length))
    } else if (declaredCount !== ops.length) {
      addFail(readmeRel + ':' + declaredCountLine + ' (接口数)', String(declaredCount), String(ops.length))
    } else {
      addPass()
    }

    // ③ 汇总章小节数
    if (!hasYaml) {
      addSkip(svc + ': 缺 ' + yamlRel + ',③ 汇总小节数无 operation 数可比')
    } else if (!summaryExists) {
      // 汇总章整体不存在:整条断言只打一条 SKIP(逐服务重复 9 次没有信息量),见循环后的汇总 SKIP
      summarySkippedServices += 1
    } else {
      const sections = countSummarySections(summaryText, svc.toUpperCase())
      if (sections !== ops.length) {
        addFail(SUMMARY_DOC + ' [' + svc + '] (汇总小节)', String(sections), String(ops.length))
      } else {
        addPass()
      }
    }

    facts.push({
      svc,
      readme: hasReadme ? readmeRel : '(缺)',
      version,
      versionLine,
      declaredCount,
      declaredCountLine,
      yaml: hasYaml ? yamlRel : '(缺)',
      yamlVersion,
      yamlVersionLine,
      ops: ops.length,
    })
  }
  if (!summaryExists && summarySkippedServices > 0) {
    addSkip('汇总章不存在:' + SUMMARY_DOC + '(③ 汇总章的接口小节数整条断言跳过,' +
      summarySkippedServices + ' 个服务的 operation 数已统计,见 --verbose;不算失败)')
  }

  // ④ 编号引用:全仓 md 的 E-/P-/C- 编号必须能在登记表中找到
  const registryAbs = REGISTRY_FILES.map((rel) => path.join(root, rel))
  const missingRegistry = REGISTRY_FILES.filter((rel, i) => !fs.existsSync(registryAbs[i]))
  if (missingRegistry.length > 0) {
    addSkip('登记表缺失(' + missingRegistry.join('、') + '),④ 编号引用跳过')
  } else {
    const defs = parseRegistryIds(registryAbs)
    // 历史区:只追加不改写的历史日志不计入编号存在性断言;排除必须可见(见下方 SKIP 行)
    const historicalPresent = HISTORICAL_DIRS.filter((dir) => {
      const abs = path.join(root, dir)
      return fs.existsSync(abs) && fs.statSync(abs).isDirectory()
    })
    for (const dir of historicalPresent) {
      addSkip(dir + '/（历史日志，不计入编号存在性断言）')
    }
    const mdFiles = collectMarkdown(root, historicalPresent)
    let dangling = 0
    for (const abs of mdFiles) {
      let text
      try {
        text = readText(abs)
      } catch {
        continue
      }
      const rel = relOf(root, abs)
      const seen = new Set()
      const lines = text.split('\n')
      for (let i = 0; i < lines.length; i += 1) {
        REF_RE.lastIndex = 0
        let m
        while ((m = REF_RE.exec(lines[i])) !== null) {
          const id = m[1] + '-' + String(Number(m[2])).padStart(2, '0')
          if (defs.has(id)) continue
          const key = i + '\u0000' + id
          if (seen.has(key)) continue
          seen.add(key)
          dangling += 1
          addFail(rel + ':' + (i + 1) + ' (编号引用)', id, '登记表中不存在')
        }
      }
    }
    if (dangling === 0) addPass()
  }

  // ── 输出 ───────────────────────────────────────────────────────────────────
  const out = []
  out.push('文档一致性检查:' + SERVICES_DIR + '/*/' + README_NAME + ' ↔ ' + OPENAPI_NAME +
    ' + ' + SUMMARY_DOC + ' + 登记表 {' + REGISTRY_FILES.map((rel) => path.basename(rel)).join(', ') + '}')
  out.push('服务 ' + services.length + ' 个:' + services.join('、'))
  if (opts.verbose) {
    for (const f of facts) {
      out.push('  锚点 ' + f.svc + ': README ' + (f.version ?? '(未声明)') +
        (f.versionLine ? '(第 ' + f.versionLine + ' 行)' : '') + ' / ' + (f.declaredCount ?? '(未声明)') + ' 个' +
        ' | openapi ' + (f.yamlVersion ?? '(缺)') + ' / ' + f.ops + ' operation')
    }
  }
  for (const f of facts) {
    // 逐服务 operation 计数(便于核对口径:按 method 计)
    if (opts.verbose) out.push('  operation ' + f.svc + ': ' + f.ops)
  }
  out.push('')
  for (const s of skips) out.push('SKIP ' + s)
  if (skips.length > 0) out.push('')
  if (diffs.length === 0) {
    out.push('无差异。')
  } else {
    out.push('文件 | 声明值 | 实际值')
    for (const [file, declared, actual] of diffs) out.push('| ' + file + ' | ' + declared + ' | ' + actual + ' |')
  }
  out.push('')
  out.push('PASS ' + pass + ' / FAIL ' + fail + ' / SKIP ' + skips.length)
  if (opts.report) out.push('模式:--report(只报告不阻断,退出码 0)')
  process.stdout.write(out.join('\n') + '\n')
  return fail > 0 && !opts.report ? 1 : 0
}

/** 仅在被直接执行时跑主流程(被 import 时只暴露纯函数,便于自检)。 */
const invokedDirectly =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) {
  try {
    process.exit(run(process.argv.slice(2)))
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write('错误:' + e.message + '\n' + USAGE + '\n')
      process.exit(2)
    }
    process.stderr.write('错误:检查执行失败:' + (e && e.message ? e.message : String(e)) + '\n')
    process.exit(2)
  }
}