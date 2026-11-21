#!/usr/bin/env node
/**
 * 契约漂移检查器 —— services/<svc>/docs/openapi.yaml 与同目录 openapi.apifox.json 的 operation 集合必须一致。
 * 任务来源:openspec/changes/establish-runnable-baseline 任务 8.2;规范依据:
 * openspec/specs/contract-conformance/spec.md「契约是唯一事实源」「派生文档一致性可机器校验」。
 *
 * 为什么要这个门禁
 *   `openapi.yaml` 是唯一可手改的契约源(SSOT),`openapi.apifox.json` 是喂 Apifox/前端 mock 的派生导出物。
 *   派生物的天然失效方式是「导出后契约又改了,但没人重新导出」——本仓已实测存在这种漂移(见下),
 *   靠人眼比对两份上千行的文件不现实,所以把「operation 集合一致」做成脚本。
 *
 * 实测数据形态(先看清再写,不做「与 yaml 同构」的假设)
 *   - 9 份 openapi.yaml 均为**块式** YAML;paths 在顶层 `paths:` 下,path 键缩进 2,method 键缩进 4。
 *   - 8 份 openapi.apifox.json(acc/aicore/assist/cred/delivery/prod/profile/trade)均为**标准 OpenAPI 3.0.3 JSON**:
 *     顶层键 `openapi / info / servers / tags / security / paths / components / x-external-interfaces`,
 *     operation 就在 `paths[<path>][<method>]`;path item 无 `$ref`;method 键只含 8 种 HTTP 方法。
 *   - gateway 只有 openapi.yaml、**没有** apifox 产物 → 按口径 SKIP,不算失败(本仓同类服务可能陆续出现)。
 *   - 业务服务的 operation 目前**普遍没有 operationId**(仅 gateway 有 2 条),故必须支持降级比对(见下)。
 *
 * 比对口径(任务书给定,不得放宽)
 *   - 比对键:`<METHOD> <path>`。path 按字面比较(含 `{rpcId}` 这类模板段),不做路由归一化 —— 本脚本只查
 *     「派生物是否与契约同集合」,不承担「路径设计是否合理」的判断。
 *   - operationId:两侧都有则一并比对,不同即判差异(输出 OPID 行);
 *     任一侧缺失则**降级**为只比 method+path,并打印 `WARN 无 operationId`(降级不是失败,但必须可见)。
 *   - 差异方向以**契约(yaml)为准**:yaml 有、apifox 无 → `<svc> MISSING <METHOD> <path>`;
 *     apifox 有、yaml 无 → `<svc> EXTRA <METHOD> <path>`(派生物多出的多半是契约里已删的旧接口)。
 *
 * 两种模式(design D9:先只报告,再阻断)
 *   - 默认(阻断):发现差异 exit 1,供 pre-commit / CI 使用。
 *   - `--report`(只报告):照常打印全部差异,但**恒 exit 0**。首轮接入用它出清单,
 *     避免文档既有漂移让第一次提交就卡死、最后被 `--no-verify` 绕过。
 *   - 退出码:0 无差异(或 --report);1 有差异(含单服务的结构错误,见下);2 用法错误(未知参数、找不到服务目录)。
 *   - 单服务的结构错误(JSON 解析失败、顶层无 paths、YAML 的 paths 不是块式)记为 FAIL 并带文件/行号,
 *     不中断其余服务 —— 一份坏掉的派生物不该让整轮检查失去其余服务的结论。
 *
 * 实测已知差异(写脚本时点,供首轮 --report 对账;修平后这两条自然消失)
 *   - delivery:yaml 38 个 operation,apifox 30 个,缺 8 个(MISSING),如 POST /delivery/ops/riders、
 *     PUT /delivery/rider/online-status、/delivery/ops/orders/{orderId}/restore 等。
 *   - prod:yaml 13 个,apifox 10 个,缺 3 个:POST /prod/items/{itemId}/review、GET /prod/inquiries、
 *     GET /prod/items/recommended。
 *   按 D9,本轮只做「报得出来」,不为了让门禁变绿去改任何契约或派生文件。
 *
 * 零第三方依赖:只用 node 内置的 fs / path / process。
 * 为什么不用 YAML 库:本仓零依赖约束(脚本在 CI 上不再装包);这里只需要「paths → method 键」这一层,
 * 用缩进扫描足够,且用「先抹掉块标量内容」的前置步骤避开 description 里出现 `/acc/...`、`get:` 这类
 * 缩进更深的正文造成的误判。代价是**只支持块式 paths 写法**;遇到 `paths: {}` 之类非块式写法会显式判红
 * 并给出文件与行号,而不是悄悄报「0 个 operation」(静默少解析 = 门禁假绿,比报错更糟)。
 *
 * 用法:node scripts/check-contract-drift.mjs [--report] [--root <path>]
 *   --report     只报告,恒 exit 0
 *   --root <p>   仓库根,默认 process.cwd()(便于在临时夹具上自检)
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 8 种 HTTP method(OpenAPI 3 允许的全部),顺序固定,用于输出稳定排序 */
const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']
const METHOD_SET = new Set(HTTP_METHODS)
/** 服务目录:services/<svc>/docs/{openapi.yaml,openapi.apifox.json} */
const SERVICES_DIR = 'services'
const YAML_NAME = 'openapi.yaml'
const APIFOX_NAME = 'openapi.apifox.json'
const USAGE = [
  '用法:node scripts/check-contract-drift.mjs [--report] [--root <path>]',
  '  --report     只报告差异,恒 exit 0(design D9 的首轮接入模式)',
  '  --root <p>   仓库根,默认 process.cwd()',
  '  --help       打印本说明',
  '退出码:0 无差异 / --report;1 有差异;2 用法错误',
].join('\n')

const relOf = (root, absPath) => relative(root, absPath).split(sep).join('/')

// ── 参数与仓库结构 ────────────────────────────────────────────────────────────
class FatalError extends Error {}

/** @returns {{report:boolean, root:string}|null} null 表示 --help */
function parseArgs(argv) {
  let report = false
  let root = process.cwd()
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') return null
    if (arg === '--report') {
      report = true
      continue
    }
    if (arg === '--root') {
      i += 1
      if (i >= argv.length || argv[i] === '') throw new FatalError('--root 缺少目录参数')
      root = resolve(process.cwd(), argv[i])
      continue
    }
    if (arg.startsWith('--root=')) {
      const value = arg.slice('--root='.length)
      if (value === '') throw new FatalError('--root 缺少目录参数')
      root = resolve(process.cwd(), value)
      continue
    }
    throw new FatalError('未知参数 ' + arg)
  }
  return { report, root }
}

/**
 * 扫描 services/ 下同时有 docs/openapi.yaml 或 docs/openapi.apifox.json 的服务,按名排序。
 * 两类文件都算「该服务存在」:只有派生物没有契约同样要报出来(契约缺失是硬错,不能静默跳过)。
 */
function listServices(servicesDir) {
  let entries
  try {
    entries = readdirSync(servicesDir, { withFileTypes: true })
  } catch {
    throw new FatalError('读不到服务目录 ' + servicesDir)
  }
  const services = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const docsDir = join(servicesDir, entry.name, 'docs')
    const yamlPath = join(docsDir, YAML_NAME)
    const apifoxPath = join(docsDir, APIFOX_NAME)
    const hasYaml = existsSync(yamlPath) && statSync(yamlPath).isFile()
    const hasApifox = existsSync(apifoxPath) && statSync(apifoxPath).isFile()
    if (hasYaml || hasApifox) {
      services.push({ name: entry.name, yamlPath, apifoxPath, hasYaml, hasApifox })
    }
  }
  return services.sort((a, b) => a.name.localeCompare(b.name))
}

// ── YAML:块式 paths 的 operation 提取 ─────────────────────────────────────────
const indentWidth = (line) => {
  let n = 0
  while (n < line.length && line[n] === ' ') n += 1
  return n
}

/** 块标量起始行:`description: |` / `summary: >-` / `- |2` 等(值以 | 或 > 结尾) */
const BLOCK_SCALAR_RE = /(?:^|[:\s])[|>][+-]?\d*$/

/**
 * 把块标量(description/summary 里的多行正文)内容行抹成空行,行号与缩进结构不变。
 * 目的:正文里可能出现缩进比正文头更深的 `/acc/auth/login`、`get:` 等文本,
 * 不抹掉就会被缩进扫描当成 path / method。抹成空行而不是删除,保证报错行号仍对得上原文件。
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
    // 注释行不是标量头(避免 `# foo: |` 这种注释把后面正文全抹掉)
    if (trimmed !== '' && !trimmed.startsWith('#') && BLOCK_SCALAR_RE.test(trimmed)) {
      bodyIndent = indentWidth(raw)
    }
  }
  return out
}

/** 去掉行尾注释(仅用于未加引号的标量值),再剥外层引号 */
function scalarValue(rawValue) {
  let value = rawValue.trim()
  if (!/^["']/.test(value)) value = value.replace(/\s+#.*$/, '').trim()
  const quoted = value.match(/^(?:"([^"]*)"|'([^']*)')$/)
  if (quoted) return quoted[1] ?? quoted[2]
  return value
}

/**
 * 解析一份块式 openapi.yaml 的 operation 列表。
 * 只认这一层结构:顶层 `paths:` → 缩进 pathIndent 的 `/xxx:` → 该 path item 首个子键缩进 childIndent
 * 的 HTTP method 键 → 更深缩进里的 `operationId:`。其余键(parameters/summary/servers/$ref)跳过。
 * @returns {{operations: Array<{method:string, path:string, operationId:string|null, line:number}>}}
 */
function parseYamlOperations(absPath) {
  let text
  try {
    text = readFileSync(absPath, 'utf8')
  } catch (error) {
    throw new FatalError('读取失败:' + (error instanceof Error ? error.message : String(error)))
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const lines = blankBlockScalarBodies(text.split(/\r?\n/))
  const operations = []
  let inPaths = false
  let pathIndent = -1
  let childIndent = -1
  let currentPath = null
  let currentOp = null

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const trimmed = raw.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const indent = indentWidth(raw)

    if (!inPaths) {
      // 顶层 `paths:` 必须换行接块,否则不猜
      if (/^paths\s*:/.test(raw)) {
        if (/^paths\s*:\s*(?:#.*)?$/.test(raw)) {
          inPaths = true
          continue
        }
        throw new FatalError(
          'paths 不是块式写法(脚本只支持 "paths:" 换行后缩进的块式 YAML):' +
            relOf(process.cwd(), absPath) +
            ' 第 ' +
            (i + 1) +
            ' 行',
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
        currentOp = null
        childIndent = -1
      }
      continue
    }

    if (childIndent < 0) childIndent = indent
    if (indent === childIndent) {
      // 没有归属的 path(理论上不合法)不记录,避免造出 "GET null" 这种假 key
      if (currentPath === null) continue
      const methodMatch = trimmed.match(/^([A-Za-z]+)\s*:\s*(?:#.*)?$/)
      if (methodMatch && METHOD_SET.has(methodMatch[1])) {
        currentOp = { method: methodMatch[1], path: currentPath, operationId: null, line: i + 1 }
        operations.push(currentOp)
      } else {
        // parameters / $ref / servers / summary / description:不是 operation
        currentOp = null
      }
      continue
    }
    // operation 内部:只取 operationId;其余字段(含 requestBody 里的 "get" 之类)一律不看
    if (currentOp && indent > childIndent) {
      const opIdMatch = trimmed.match(/^operationId\s*:\s*(.+)$/)
      if (opIdMatch) currentOp.operationId = scalarValue(opIdMatch[1]) || null
    }
  }

  if (!inPaths) {
    throw new FatalError(
      '未找到顶层 paths: 块(不是合法 OpenAPI 结构,或文件为空):' + relOf(process.cwd(), absPath),
    )
  }
  return { operations }
}

// ── apifox JSON:标准 OpenAPI 3.0.3 JSON 的 operation 提取 ─────────────────────
/**
 * 解析一份 openapi.apifox.json。产物是标准 OpenAPI JSON,operation 在 paths[<path>][<method>]。
 * 顶层没有 paths 对象时直接判结构错误(不猜 `data.paths` 之类的包装,猜错会得到「全 MISSING」的假差异)。
 * @returns {{operations: Array<{method:string, path:string, operationId:string|null, line:number|null}>}}
 */
function parseApifoxOperations(absPath) {
  let text
  try {
    text = readFileSync(absPath, 'utf8')
  } catch (error) {
    throw new FatalError('读取失败:' + (error instanceof Error ? error.message : String(error)))
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  let json
  try {
    json = JSON.parse(text)
  } catch (error) {
    throw new FatalError('JSON 解析失败:' + (error instanceof Error ? error.message : String(error)))
  }
  const paths = json && json.paths
  if (!paths || typeof paths !== 'object' || Array.isArray(paths)) {
    throw new FatalError(
      '缺少顶层 paths 对象(顶层键:' +
        Object.keys(json && typeof json === 'object' ? json : {}).join(', ') +
        ');不猜包装结构',
    )
  }
  const operations = []
  for (const path of Object.keys(paths)) {
    const item = paths[path]
    if (!item || typeof item !== 'object') continue
    for (const method of HTTP_METHODS) {
      const op = item[method]
      if (!op || typeof op !== 'object') continue
      const rawOpId = typeof op.operationId === 'string' ? op.operationId.trim() : ''
      const operationId = rawOpId !== '' ? rawOpId : null
      operations.push({ method, path, operationId, line: null })
    }
  }
  return { operations }
}

// ── 比对 ─────────────────────────────────────────────────────────────────────
const opKey = (op) => op.method.toUpperCase() + ' ' + op.path

/**
 * 比对单服务。差异方向以契约(yaml)为准。
 * @returns {{status:'PASS'|'FAIL'|'SKIP', lines:string[], warnLines:string[], detail:string}}
 */
function compareService(service) {
  const lines = []
  const warnLines = []

  if (!service.hasYaml) {
    return {
      status: 'FAIL',
      lines,
      warnLines,
      detail: 'FAIL ' + service.name + ' 缺 docs/' + YAML_NAME + '(契约不存在,派生物无对照)',
    }
  }
  if (!service.hasApifox) {
    return {
      status: 'SKIP',
      lines,
      warnLines,
      detail: 'SKIP ' + service.name + ' 无 apifox 产物',
    }
  }

  const { operations: yamlOps } = parseYamlOperations(service.yamlPath)
  const { operations: apifoxOps } = parseApifoxOperations(service.apifoxPath)

  const yamlMap = new Map()
  for (const op of yamlOps) {
    const key = opKey(op)
    if (yamlMap.has(key)) {
      warnLines.push(
        'WARN 重复 operation(' + service.name + ') ' + key + '(契约里声明了两次,按一条比对)',
      )
      continue
    }
    yamlMap.set(key, op)
  }
  const apifoxMap = new Map()
  for (const op of apifoxOps) {
    const key = opKey(op)
    if (apifoxMap.has(key)) {
      warnLines.push(
        'WARN 重复 operation(' + service.name + ') ' + key + '(派生物里出现两次,按一条比对)',
      )
      continue
    }
    apifoxMap.set(key, op)
  }

  const missing = [...yamlMap.keys()].filter((key) => !apifoxMap.has(key)).sort()
  const extra = [...apifoxMap.keys()].filter((key) => !yamlMap.has(key)).sort()
  const opidDiffs = []
  let degraded = 0
  for (const [key, yamlOp] of yamlMap) {
    const apifoxOp = apifoxMap.get(key)
    if (!apifoxOp) continue
    if (yamlOp.operationId && apifoxOp.operationId) {
      if (yamlOp.operationId !== apifoxOp.operationId) {
        opidDiffs.push(
          service.name +
            ' OPID ' +
            key +
            ' yaml=' +
            yamlOp.operationId +
            ' apifox=' +
            apifoxOp.operationId,
        )
      }
    } else {
      // 任一侧缺失 → 降级:这条只比 method+path,不因 operationId 判红
      degraded += 1
    }
  }

  if (degraded > 0) {
    warnLines.push(
      'WARN 无 operationId(' +
        service.name +
        ') ' +
        degraded +
        '/' +
        Math.min(yamlMap.size, apifoxMap.size) +
        ' 个 operation 至少一侧没有 operationId,已降级为只比 method+path',
    )
  }

  const detail =
    service.name +
    ' ' +
    (missing.length + extra.length + opidDiffs.length === 0 ? 'OK ' : 'FAIL ') +
    yamlMap.size +
    ' 个 operation(yaml ' +
    yamlMap.size +
    ' / apifox ' +
    apifoxMap.size +
    ')'

  if (missing.length + extra.length + opidDiffs.length === 0) {
    return { status: 'PASS', lines, warnLines, detail }
  }
  for (const key of missing) lines.push(service.name + ' MISSING ' + key)
  for (const key of extra) lines.push(service.name + ' EXTRA ' + key)
  lines.push(...opidDiffs)
  return { status: 'FAIL', lines, warnLines, detail }
}

// ── 主流程 ───────────────────────────────────────────────────────────────────
/**
 * @param {string[]} argv
 * @returns {number} 退出码
 */
export function run(argv) {
  const parsed = parseArgs(argv)
  if (!parsed) {
    console.log(USAGE)
    return 0
  }
  const { report, root } = parsed
  const servicesDir = join(root, SERVICES_DIR)
  const services = listServices(servicesDir)
  if (services.length === 0) {
    throw new FatalError('在 ' + relOf(root, servicesDir) + ' 下没有找到任何 docs/openapi.yaml 服务')
  }

  console.log('契约漂移检查:' + SERVICES_DIR + '/<svc>/docs/' + YAML_NAME + ' ↔ ' + APIFOX_NAME)
  console.log('  仓库根:' + root)
  console.log(
    '  模式:' +
      (report
        ? '只报告(--report,差异也 exit 0)'
        : '阻断(有差异 exit 1;首轮接入请先用 --report)'),
  )
  console.log('  比对键:<METHOD> <path>;两侧都有 operationId 时一并比对,任一侧缺失则降级并告警')
  console.log(
    '  服务 ' +
      services.length +
      ' 个:' +
      services.map((service) => service.name).join('、'),
  )

  let pass = 0
  let fail = 0
  let skip = 0
  const problemLines = []
  const warnLines = []

  for (const service of services) {
    let result
    try {
      result = compareService(service)
    } catch (error) {
      // 单服务的结构错误(坏 JSON / 无 paths 块)按失败报出,不中断其余服务
      if (!(error instanceof FatalError)) throw error
      result = {
        status: 'FAIL',
        lines: [],
        warnLines: [],
        detail: 'FAIL ' + service.name + ' ' + error.message,
      }
    }
    if (result.status === 'PASS') pass += 1
    else if (result.status === 'SKIP') skip += 1
    else fail += 1
    console.log(result.detail)
    warnLines.push(...result.warnLines)
    problemLines.push(...result.lines)
  }

  if (warnLines.length > 0) {
    console.log('')
    for (const line of warnLines) console.log(line)
  }
  if (problemLines.length > 0) {
    console.log('')
    console.log('差异(契约 → 派生物;MISSING = 契约有派生物无,EXTRA = 派生物有契约无):')
    for (const line of problemLines) console.log('  ' + line)
  }
  console.log('')
  console.log('PASS ' + pass + ' / FAIL ' + fail + ' / SKIP ' + skip)
  if (report && fail > 0) {
    console.log('注:--report 模式下 FAIL 不影响退出码;差异修平后去掉 --report 即接入阻断路径。')
  }
  if (report) return 0
  return fail > 0 ? 1 : 0
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) {
  try {
    process.exitCode = run(process.argv.slice(2))
  } catch (error) {
    console.error('✗ 检查执行失败:' + (error instanceof Error ? error.message : String(error)))
    if (error instanceof FatalError) console.error(USAGE)
    process.exitCode = 2
  }
}