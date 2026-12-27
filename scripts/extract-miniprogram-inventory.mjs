#!/usr/bin/env node
/**
 * PRD34 R3 / add-handover-package-and-perf-dashboard 任务 4.1：
 * 从小程序 pages.json 的 15 条路由与页面源码中的实际调用点，静态提取
 * 「页面 × 交互项 × 接口」三元组，写入 成果/03-测试截图/inventory.md。
 *
 * 口径：
 * - 不写死清单内容：接口路径、方法、调用点行号、交互入口全部由源码解析得到；
 * - 页面范围 = pages.json 的 pages 数组；页面文件 = 从该路由 .vue 沿本地 import 可达、
 *   且位于该路由所在目录下的 .ts/.vue（同目录多页面时按 import 归属区分），
 *   排除 *.spec.ts / test-fixtures.ts / *.test.ts；
 * - 接口范围 = 页面源码里对 src/request 统一出口（request / requestImpl / resolveRequest）
 *   的直接调用，以及 @minsheng/api-client 端点函数（经 endpoints 源码解析出 method + path）
 *   的调用；会话层（src/session）对 request 的调用单列为「全局/会话层调用点」；
 * - 交互项 = Vue 模板事件（@click/@tap/@confirm…，含父组件自定义事件与 :on-* 回调）
 *   与小程序/组件生命周期（onLoad/onShow/onMounted…）经函数调用图能到达该调用点的入口；
 *   调用图找不到入口时，如实落为「模块函数 <name>（未匹配到模板/生命周期入口）」；
 * - 幂等：输出不含时间戳/随机数，重复执行得到逐字节相同的内容；
 * - 未解析路径、未匹配的 api-client 端点、aicore 已进入清单的条目数等均做自检，失败退出码非 0。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MP_SRC = path.join(REPO, 'apps/miniprogram/src')
const PAGES_DIR = path.join(MP_SRC, 'pages')
const API_ENDPOINTS_DIR = path.join(REPO, 'packages/api-client/src/endpoints')
const PAGES_JSON = path.join(MP_SRC, 'pages.json')
const COVERAGE_MD = path.join(REPO, 'perf/COVERAGE.md')
const OUT_MD = path.join(REPO, '成果/03-测试截图/inventory.md')

const EXCLUDED_FILE_PATTERNS = [/\.spec\.ts$/, /\.test\.ts$/, /test-fixtures\.ts$/, /\/test-utils\//]
const REQUEST_NAMES = new Set(['request', 'requestImpl', 'resolveRequest'])
const LIFECYCLE_LABELS = new Map([
  ['onLoad', '页面加载（onLoad）'],
  ['onShow', '页面显示（onShow）'],
  ['onReady', '页面就绪（onReady）'],
  ['onMounted', '页面挂载（onMounted）'],
  ['onHide', '页面隐藏（onHide）'],
  ['onUnload', '页面卸载（onUnload）'],
])

/** 预期业务分支：键为 `METHOD 契约路径`。只列页面源码显式处理/契约明示的预期拒绝分支。 */
const EXPECTED_BUSINESS_BRANCHES = new Map([
  ['POST /acc/auth/miniprogram/login', '401 + 2001：票据无效/已消费（login/logic.ts 显式处理，回退重新取码）'],
  ['GET /cred/score/mine', '404 + 3006：账户尚无信用档案（use-mine.ts 合法空态）'],
  ['GET /cred/merchants/{merchantId}', '404 + 3006：店铺不存在/无公示档案（shop/detail.ts 专用「店不存在」态）'],
  ['GET /delivery/orders/{orderId}/rider-location', '422 + 3007：非配送中位置不可见（use-logistics.ts 终止轮询）'],
  ['POST /prod/seckill/activities/{actId}/order', '业务码 3007：售罄/未开始/超限购（use-seckill.ts 落「不可再抢」）'],
  ['POST /trade/orders/{orderId}/accept', '业务码 3007：非待验收状态（list-data.ts 引契约默认口径）'],
])
const AUTH_GUARD_EXPECTED = '401 + 2001：未登录/令牌失效（页面守卫回登录页；request/session 层换发一次后仍失败）'

/* ────────────────────────────── 通用工具 ────────────────────────────── */

const toPosix = (p) => p.replace(/\\/g, '/')
const rel = (p) => toPosix(path.relative(REPO, p))

function listSourceFiles(dir) {
  const out = []
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...listSourceFiles(abs))
    } else if (/\.(ts|vue)$/.test(entry.name)) {
      const r = toPosix(abs)
      if (!EXCLUDED_FILE_PATTERNS.some((re) => re.test(r))) out.push(abs)
    }
  }
  return out.sort()
}

function countNewlines(text) {
  let n = 0
  for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) === 10) n += 1
  return n
}

const md = (value) =>
  String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim()

/* ─────────────────────── Vue SFC / TS 解析与索引 ─────────────────────── */

const fileCache = new Map()

function resolveModuleFile(fromAbs, spec) {
  let base
  if (spec.startsWith('@/')) base = path.join(MP_SRC, spec.slice(2))
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromAbs), spec)
  else return null
  const candidates = [base, `${base}.ts`, `${base}.vue`, `${base}/index.ts`, `${base}/index.vue`]
  for (const c of candidates) {
    try {
      if (fs.statSync(c).isFile()) return path.resolve(c)
    } catch {
      /* 继续尝试下一个候选 */
    }
  }
  return null
}

function splitVue(raw) {
  const scriptMatch = /<script\b[^>]*>([\s\S]*?)<\/script>/.exec(raw)
  const script = scriptMatch ? scriptMatch[1] : ''
  let scriptBaseLine = 0
  if (scriptMatch) {
    const contentStart = scriptMatch.index + scriptMatch[0].indexOf('>') + 1
    scriptBaseLine = countNewlines(raw.slice(0, contentStart))
  }
  const beforeScript = scriptMatch ? raw.slice(0, scriptMatch.index) : raw
  const tplOpen = beforeScript.indexOf('<template')
  let template = ''
  let templateBaseLine = 0
  if (tplOpen >= 0) {
    const contentStart = beforeScript.indexOf('>', tplOpen) + 1
    const tplClose = beforeScript.lastIndexOf('</template>')
    if (tplClose > contentStart) {
      template = beforeScript.slice(contentStart, tplClose)
      templateBaseLine = countNewlines(raw.slice(0, contentStart))
    }
  }
  return { script, scriptBaseLine, template, templateBaseLine }
}

function parseTags(template) {
  const tags = []
  let i = 0
  while (i < template.length) {
    if (template.startsWith('<!--', i)) {
      const end = template.indexOf('-->', i + 4)
      i = end === -1 ? template.length : end + 3
      continue
    }
    if (template[i] !== '<') {
      i += 1
      continue
    }
    const closing = template[i + 1] === '/'
    const m = /^<(\/?)([A-Za-z][\w-]*)/.exec(template.slice(i))
    if (!m) {
      i += 1
      continue
    }
    let j = i + m[0].length
    let quote = null
    while (j < template.length) {
      const ch = template[j]
      if (quote) {
        if (ch === quote) quote = null
      } else if (ch === '"' || ch === "'") {
        quote = ch
      } else if (ch === '>') {
        break
      }
      j += 1
    }
    const rawInside = template.slice(i + m[0].length, j)
    const selfClose = !closing && /\/\s*$/.test(rawInside)
    tags.push({
      tag: m[2],
      closing,
      selfClose,
      start: i,
      end: j + 1,
      attrText: closing ? '' : rawInside.replace(/\/\s*$/, ''),
    })
    i = j + 1
  }
  return tags
}

function elementText(template, tags, index) {
  const open = tags[index]
  if (!open || open.closing || open.selfClose) return ''
  let depth = 0
  for (let j = index + 1; j < tags.length; j += 1) {
    const t = tags[j]
    if (t.tag !== open.tag) continue
    if (t.closing) {
      if (depth === 0) {
        return template.slice(open.end, t.start)
      }
      depth -= 1
    } else if (!t.selfClose) {
      depth += 1
    }
  }
  return ''
}

function cleanText(raw) {
  return raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\{\{([\s\S]*?)\}\}/g, (_m, expr) => `{{${String(expr).trim()}}}`)
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
}

function attrValue(attrText, names) {
  for (const name of names) {
    const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`)
    const m = re.exec(attrText)
    if (m) return m[1]
  }
  return ''
}

function elementDisplay(tag, text) {
  const lower = tag.toLowerCase()
  if (lower === 'button') return `按钮「${text || '（无文本）'}」`
  if (lower === 'input' || lower === 'textarea' || lower === 'picker') return `输入项「${text || '（无占位文本）'}」`
  if (/^[A-Z]/.test(tag) || tag.includes('-')) return `组件<${tag}>${text ? `「${text}」` : ''}`
  return `元素<${tag}>${text ? `「${text}」` : ''}`
}

function handlerNames(expr) {
  const names = new Set()
  const callRe = /([A-Za-z_$][\w$]*)\s*\(/g
  let m
  let sawCall = false
  while ((m = callRe.exec(expr)) !== null) {
    sawCall = true
    if (!['emit', '$emit'].includes(m[1])) names.add(m[1])
  }
  if (!sawCall) {
    const idRe = /[A-Za-z_$][\w$]*/g
    let last = null
    while ((m = idRe.exec(expr)) !== null) last = m[0]
    if (last) names.add(last)
  }
  return [...names]
}

function functionNameOfNode(node) {
  if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) {
    return node.name && ts.isIdentifier(node.name) ? node.name.text : node.name ? node.name.getText() : null
  }
  if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) return null
  const p = node.parent
  if (!p) return null
  if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text
  if (ts.isPropertyAssignment(p)) {
    if (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) || ts.isNumericLiteral(p.name)) return p.name.text
  }
  if (ts.isPropertyDeclaration(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) return p.name.text
  return null
}

function loadFile(abs) {
  const key = path.resolve(abs)
  if (fileCache.has(key)) return fileCache.get(key)
  const raw = fs.readFileSync(key, 'utf8')
  const isVue = key.endsWith('.vue')
  const split = isVue ? splitVue(raw) : { script: raw, scriptBaseLine: 0, template: '', templateBaseLine: 0 }
  const sf = ts.createSourceFile(key, split.script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const ctx = {
    abs: key,
    rel: rel(key),
    raw,
    isVue,
    script: split.script,
    baseLine: split.scriptBaseLine,
    template: split.template,
    templateBaseLine: split.templateBaseLine,
    sf,
    imports: new Map(),
    consts: new Map(),
    funcs: [],
    aliases: [],
    apiNamespaces: new Map(),
    requestNames: new Set(),
  }
  fileCache.set(key, ctx)
  indexFile(ctx)
  return ctx
}

function indexFile(ctx) {
  const sf = ctx.sf
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const module = stmt.moduleSpecifier.text
      const target = resolveModuleFile(ctx.abs, module)
      const clause = stmt.importClause
      const typeOnlyImport = clause?.isTypeOnly === true
      if (clause?.name) {
        ctx.imports.set(clause.name.text, { module, target, importedName: 'default', kind: 'default', typeOnly: typeOnlyImport })
      }
      const bindings = clause?.namedBindings
      if (bindings && ts.isNamespaceImport(bindings)) {
        ctx.imports.set(bindings.name.text, { module, target, importedName: '*', kind: 'namespace', typeOnly: typeOnlyImport })
      }
      if (bindings && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          const importedName = el.propertyName ? el.propertyName.text : el.name.text
          ctx.imports.set(el.name.text, {
            module,
            target,
            importedName,
            kind: 'named',
            typeOnly: typeOnlyImport || el.isTypeOnly,
          })
          if (!typeOnlyImport && !el.isTypeOnly) {
            if (module === '@minsheng/api-client' && ENDPOINT_NAMESPACES.has(importedName)) {
              ctx.apiNamespaces.set(el.name.text, importedName)
            }
            if (REQUEST_NAMES.has(importedName) && /(^|\/)request(\/index)?$/.test(module.replace(/\.[tj]s$/, ''))) {
              ctx.requestNames.add(el.name.text)
            }
          }
        }
      }
    }
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          ctx.consts.set(decl.name.text, { init: decl.initializer, ctx })
        }
      }
    }
  }

  const walk = (node) => {
    if (
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node)
    ) {
      const name = functionNameOfNode(node)
      if (name) ctx.funcs.push({ name, node, ctx: ctx })
    }
    if (ts.isPropertyAssignment(node)) {
      const pname =
        ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) || ts.isNumericLiteral(node.name)
          ? node.name.text
          : null
      if (pname && node.initializer) {
        for (const ref of functionRefs(node.initializer)) {
          ctx.aliases.push({ name: pname, target: ref })
        }
      }
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      // 依赖注入/别名：const fetchPage = options.fetchPage ?? fetchRedBlackPage
      for (const ref of functionRefs(node.initializer)) {
        ctx.aliases.push({ name: node.name.text, target: ref })
      }
    }
    if (ts.isShorthandPropertyAssignment(node)) {
      ctx.aliases.push({ name: node.name.text, target: node.name.text })
    }
    ts.forEachChild(node, walk)
  }
  walk(sf)
}

/* ─────────────────────────── api-client 端点索引 ─────────────────────────── */

const ENDPOINT_NAMESPACES = new Set()
const endpointMap = new Map() // `${ns}.${fn}` -> { method, path }
const endpointProblems = []

function initEndpoints() {
  if (!fs.existsSync(API_ENDPOINTS_DIR)) {
    endpointProblems.push(`缺少目录 ${rel(API_ENDPOINTS_DIR)}`)
    return
  }
  for (const entry of fs.readdirSync(API_ENDPOINTS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const ns = entry.name
    ENDPOINT_NAMESPACES.add(ns)
    const indexAbs = path.join(API_ENDPOINTS_DIR, ns, 'index.ts')
    if (!fs.existsSync(indexAbs)) {
      // 例如 gateway：只有 NOTE.md 的运维接口命名空间，本就不建端点函数。
      ENDPOINT_NAMESPACES.delete(ns)
      continue
    }
    const ctx = loadFile(indexAbs)
    for (const stmt of ctx.sf.statements) {
      if (!ts.isVariableStatement(stmt)) continue
      const exported = stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      if (!exported) continue
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue
        if (!ts.isArrowFunction(decl.initializer) && !ts.isFunctionExpression(decl.initializer)) continue
        const reqCall = findInnerRequestCall(decl.initializer)
        if (!reqCall) {
          endpointProblems.push(`端点 ${ns}.${decl.name.text} 未找到内部 request 调用`)
          continue
        }
        const pathValue = resolveExprPath(reqCall.arguments[0], ctx, new Set())
        if (!pathValue) {
          endpointProblems.push(`端点 ${ns}.${decl.name.text} 的 path 无法解析`)
          continue
        }
        const method = methodOfCall(reqCall)
        endpointMap.set(`${ns}.${decl.name.text}`, {
          method,
          path: normalizePath(pathValue),
          ns,
          fn: decl.name.text,
        })
      }
    }
  }
}

function findInnerRequestCall(node) {
  let found = null
  const visit = (n) => {
    if (found) return
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'request') {
      found = n
      return
    }
    ts.forEachChild(n, visit)
  }
  visit(node)
  return found
}

/* ───────────────────────────── 路径表达式解析 ───────────────────────────── */

function unwrapExpr(expr) {
  let cur = expr
  for (;;) {
    if (!cur) return cur
    if (
      ts.isParenthesizedExpression(cur) ||
      ts.isAsExpression(cur) ||
      ts.isNonNullExpression(cur) ||
      ts.isTypeAssertionExpression(cur) ||
      (ts.isSatisfiesExpression && ts.isSatisfiesExpression(cur))
    ) {
      cur = cur.expression
      continue
    }
    return cur
  }
}

function placeholderOf(expr) {
  const e = unwrapExpr(expr)
  if (e && ts.isIdentifier(e)) return `{${e.text}}`
  if (e && ts.isPropertyAccessExpression(e)) return `{${e.name.text}}`
  if (e && ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'encodeURIComponent') {
    const inner = unwrapExpr(e.arguments[0])
    if (inner && ts.isIdentifier(inner)) return `{${inner.text}}`
  }
  return '{param}'
}

function normalizePath(p) {
  return String(p).replace(/\s+/g, '')
}

function resolveExprPath(expr, ctx, seen) {
  const e = unwrapExpr(expr)
  if (!e) return null
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text
  if (ts.isTemplateExpression(e)) {
    let out = e.head.text
    for (const span of e.templateSpans) {
      out += placeholderOf(span.expression)
      out += span.literal.text
    }
    return out
  }
  if (ts.isIdentifier(e)) return resolveIdentifierPath(e.text, ctx, seen)
  if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = resolveExprPath(e.left, ctx, seen)
    const right = resolveExprPath(e.right, ctx, seen)
    if (left !== null && right !== null) return `${left}${right}`
    return null
  }
  if (ts.isCallExpression(e)) {
    const callee = unwrapExpr(e.expression)
    // 路径拼接常见写法：`TEMPLATE.replace('{orderId}', encodeURIComponent(orderId))`
    if (callee && ts.isPropertyAccessExpression(callee) && callee.name.text === 'replace' && e.arguments.length >= 2) {
      const base = resolveExprPath(callee.expression, ctx, seen)
      const search = unwrapExpr(e.arguments[0])
      if (base !== null && search && ts.isStringLiteral(search)) {
        const literalReplacement = resolveExprPath(e.arguments[1], ctx, seen)
        const replacement = literalReplacement !== null ? literalReplacement : placeholderOf(e.arguments[1])
        return base.replace(search.text, replacement)
      }
    }
    if (callee && ts.isIdentifier(callee)) {
      const fn = findFunction(callee.text, ctx, seen)
      if (fn) return resolveFunctionCallPath(fn, e.arguments, ctx, seen)
    }
    return null
  }
  if (ts.isPropertyAccessExpression(e)) {
    const obj = unwrapExpr(e.expression)
    if (obj && ts.isIdentifier(obj)) {
      const c = ctx.consts.get(obj.text)
      if (c) {
        const init = unwrapExpr(c.init)
        if (ts.isObjectLiteralExpression(init)) {
          for (const prop of init.properties) {
            if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name) && prop.name.text === e.name.text) {
              return resolveExprPath(prop.initializer, ctx, seen)
            }
          }
        }
      }
    }
    return null
  }
  return null
}

function resolveIdentifierPath(name, ctx, seen) {
  if (ctx.bindings && ctx.bindings.has(name)) {
    const binding = ctx.bindings.get(name)
    return binding ? resolveExprPath(binding.expr, binding.ctx, seen) : null
  }
  const key = `${ctx.abs}::${name}`
  if (seen.has(key)) return null
  seen.add(key)
  const c = ctx.consts.get(name)
  if (c) return resolveExprPath(c.init, c.ctx, seen)
  const imp = ctx.imports.get(name)
  if (imp && imp.target) {
    const tctx = loadFile(imp.target)
    const tconst = tctx.consts.get(imp.importedName)
    if (tconst) return resolveExprPath(tconst.init, tctx, seen)
    const tfn = findFunctionDefInCtx(imp.importedName, tctx)
    if (tfn) return resolveFunctionReturnPath(tfn, seen)
  }
  return null
}

function findFunctionDefInCtx(name, ctx) {
  return ctx.funcs.find((f) => f.name === name) || null
}

function findFunction(name, ctx) {
  const local = findFunctionDefInCtx(name, ctx)
  if (local) return local
  const imp = ctx.imports.get(name)
  if (imp && imp.target) {
    const tctx = loadFile(imp.target)
    const fn = findFunctionDefInCtx(imp.importedName, tctx)
    if (fn) return fn
  }
  return null
}

function resolveFunctionCallPath(fn, args, callerCtx, seen) {
  const bindings = new Map()
  fn.node.parameters.forEach((param, index) => {
    if (!ts.isIdentifier(param.name)) return
    const arg = args[index]
    if (arg) bindings.set(param.name.text, { expr: arg, ctx: callerCtx })
  })
  const boundCtx = Object.create(fn.ctx)
  boundCtx.bindings = bindings
  return resolveFunctionReturnPath(fn, seen, boundCtx)
}

function resolveFunctionReturnPath(fn, seen, ctxOverride) {
  const { node } = fn
  const ctx = ctxOverride ?? fn.ctx
  if (node.body && !ts.isBlock(node.body)) return resolveExprPath(node.body, ctx, seen)
  if (!node.body || !ts.isBlock(node.body)) return null
  let found = null
  const visit = (n) => {
    if (found) return
    if (n !== node && ts.isFunctionLike(n)) return
    if (ts.isReturnStatement(n) && n.expression) {
      const r = resolveExprPath(n.expression, ctx, seen)
      if (r) found = r
      return
    }
    ts.forEachChild(n, visit)
  }
  visit(node.body)
  return found
}

/* ───────────────────────────── 调用点提取 ───────────────────────────── */

function calleeName(expr) {
  const e = unwrapExpr(expr)
  if (!e) return null
  if (ts.isIdentifier(e)) return e.text
  if (ts.isPropertyAccessExpression(e)) return e.name.text
  if (ts.isCallExpression(e)) return calleeName(e.expression)
  return null
}

/** 从变量/属性/参数初始值中提取可能的函数引用名（依赖注入与 `??`/`||` 兜底） */
function functionRefs(expr) {
  const out = []
  const visit = (node) => {
    const e = unwrapExpr(node)
    if (!e) return
    if (ts.isIdentifier(e)) {
      out.push(e.text)
      return
    }
    if (ts.isPropertyAccessExpression(e)) {
      out.push(e.name.text)
      return
    }
    if (
      ts.isBinaryExpression(e) &&
      (e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        e.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
    ) {
      visit(e.left)
      visit(e.right)
      return
    }
    if (ts.isConditionalExpression(e)) {
      visit(e.whenTrue)
      visit(e.whenFalse)
      return
    }
    if (ts.isCallExpression(e)) {
      const name = calleeName(e.expression)
      if (name) out.push(name)
    }
  }
  visit(expr)
  return [...new Set(out)]
}

function methodOfCall(call) {
  const opt = call.arguments[1]
  if (!opt) return 'GET'
  const o = unwrapExpr(opt)
  if (!o || !ts.isObjectLiteralExpression(o)) return 'GET'
  for (const prop of o.properties) {
    if (ts.isPropertyAssignment(prop) && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) && prop.name.text === 'method') {
      const init = unwrapExpr(prop.initializer)
      if (init && ts.isStringLiteral(init)) return init.text.toUpperCase()
      return 'GET'
    }
    if (ts.isShorthandPropertyAssignment(prop) && prop.name.text === 'method') return 'GET'
  }
  return 'GET'
}

function requestCallKind(call, ctx, allowPropertyRequest) {
  const callee = unwrapExpr(call.expression)
  if (!callee) return null
  if (ts.isIdentifier(callee)) {
    if (REQUEST_NAMES.has(callee.text) || ctx.requestNames.has(callee.text)) return callee.text
    return null
  }
  if (ts.isCallExpression(callee)) {
    const inner = unwrapExpr(callee.expression)
    if (inner && ts.isIdentifier(inner)) {
      if (REQUEST_NAMES.has(inner.text) || ctx.requestNames.has(inner.text)) return inner.text
    }
    return null
  }
  if (allowPropertyRequest && ts.isPropertyAccessExpression(callee) && callee.name.text === 'request') {
    return `${callee.expression.getText(ctx.sf)}.request`
  }
  return null
}

function apiClientCall(call, ctx) {
  const callee = unwrapExpr(call.expression)
  if (!callee || !ts.isPropertyAccessExpression(callee)) return null
  const obj = unwrapExpr(callee.expression)
  if (!obj || !ts.isIdentifier(obj)) return null
  const ns = ctx.apiNamespaces.get(obj.text)
  if (!ns) return null
  const key = `${ns}.${callee.name.text}`
  const ep = endpointMap.get(key)
  return ep ? { key, ep } : { key, ep: null }
}

function enclosingFunction(node) {
  let p = node.parent
  while (p) {
    if (
      ts.isArrowFunction(p) ||
      ts.isFunctionExpression(p) ||
      ts.isFunctionDeclaration(p) ||
      ts.isMethodDeclaration(p)
    ) {
      const name = functionNameOfNode(p)
      if (name) return { name, node: p }
    }
    p = p.parent
  }
  return { name: '<module>', node: null }
}

function collectSites(ctx, options = {}) {
  const sites = []
  const allowPropertyRequest = options.allowPropertyRequest === true
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      // `resolveRequest(deps)<T>(path)` 的内层调用 `resolveRequest(deps)` 只是工厂调用，
      // 真正发请求的是外层调用；跳过内层，避免把 deps 当作路径。
      if (ts.isCallExpression(node.parent) && node.parent.expression === node) {
        ts.forEachChild(node, visit)
        return
      }
      const reqKind = requestCallKind(node, ctx, allowPropertyRequest)
      if (reqKind) {
        const pathValue = resolveExprPath(node.arguments[0], ctx, new Set())
        const method = methodOfCall(node)
        const owner = enclosingFunction(node)
        sites.push({
          ctx,
          node,
          kind: 'request',
          reqKind,
          method,
          path: pathValue === null ? null : normalizePath(pathValue),
          rawPath: node.arguments[0] ? node.arguments[0].getText(ctx.sf) : null,
          callText: `${node.expression.getText(ctx.sf)}(${node.arguments[0] ? node.arguments[0].getText(ctx.sf) : ''})`,
          owner: owner.name,
          ownerNode: owner.node,
          line: ctx.baseLine + ctx.sf.getLineAndCharacterOfPosition(node.getStart(ctx.sf)).line + 1,
          start: node.getStart(ctx.sf),
          end: node.getEnd(),
        })
      } else {
        const apiCall = apiClientCall(node, ctx)
        if (apiCall) {
          const owner = enclosingFunction(node)
          if (!apiCall.ep) {
            sites.push({
              ctx,
              node,
              kind: 'endpoint',
              method: null,
              path: null,
              callText: apiCall.key,
              owner: owner.name,
              line: ctx.baseLine + ctx.sf.getLineAndCharacterOfPosition(node.getStart(ctx.sf)).line + 1,
              start: node.getStart(ctx.sf),
              end: node.getEnd(),
              unresolvedEndpoint: apiCall.key,
            })
          } else {
            sites.push({
              ctx,
              node,
              kind: 'endpoint',
              endpointKey: apiCall.key,
              method: apiCall.ep.method,
              path: apiCall.ep.path,
              callText: apiCall.key,
              owner: owner.name,
              ownerNode: owner.node,
              line: ctx.baseLine + ctx.sf.getLineAndCharacterOfPosition(node.getStart(ctx.sf)).line + 1,
              start: node.getStart(ctx.sf),
              end: node.getEnd(),
            })
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(ctx.sf)
  return sites
}

/* ───────────────────────────── 交互入口提取 ───────────────────────────── */

function templateEntries(ctx) {
  const entries = []
  if (!ctx.template) return entries
  const template = ctx.template
  const tags = parseTags(template)
  // 子组件 emit 的按钮文案（用于把父组件上的 @adopt 等还原成可见按钮）
  const emitLabels = new Map()
  for (const tag of tags) {
    if (tag.closing) continue
    const clickRe = /(?:@click|v-on:click(?:\.[\w-]+)*)\s*=\s*"([^"]*)"/g
    let m
    while ((m = clickRe.exec(tag.attrText)) !== null) {
      const emitRe = /(?:\$?emit)\(\s*['"]([^'"]+)['"]/g
      let em
      while ((em = emitRe.exec(m[1])) !== null) {
        const text = cleanText(elementText(template, tags, tags.indexOf(tag)))
        if (text) {
          if (!emitLabels.has(em[1])) emitLabels.set(em[1], [])
          emitLabels.get(em[1]).push(text)
        }
      }
    }
  }

  for (let index = 0; index < tags.length; index += 1) {
    const tag = tags[index]
    if (tag.closing) continue
    const eventRe = /(^|\s)((?:@|v-on:)[A-Za-z][\w:.-]*)\s*=\s*"([^"]*)"/g
    let m
    while ((m = eventRe.exec(tag.attrText)) !== null) {
      const rawAttr = m[2]
      const expr = m[3]
      const isVOn = rawAttr.startsWith('v-on:')
      let eventName = isVOn ? rawAttr.slice('v-on:'.length) : rawAttr.slice(1)
      eventName = eventName.split('.')[0]
      const names = handlerNames(expr)
      if (names.length === 0) continue
      const text =
        cleanText(elementText(template, tags, index)) ||
        attrValue(tag.attrText, ['placeholder', 'title'])
      const isComponent = /^[A-Z]/.test(tag.tag) || tag.tag.includes('-')
      let display
      if (!text && isComponent && emitLabels.has(eventName)) {
        display = `按钮「${emitLabels.get(eventName)[0]}」（子组件事件 ${eventName}）`
      } else {
        display = elementDisplay(tag.tag, text)
      }
      entries.push({
        label: `${display} @${eventName}→${names.join('、')}`,
        names,
        file: ctx.abs,
        rangeStart: null,
        rangeEnd: null,
      })
    }
    const propRe = /(^|\s)((?::|v-bind:)on-[\w-]+)\s*=\s*"([^"]*)"/g
    let pm
    while ((pm = propRe.exec(tag.attrText)) !== null) {
      const propName = pm[2].replace(/^(:|v-bind:)/, '')
      const expr = pm[3]
      const names = handlerNames(expr)
      if (names.length === 0) continue
      entries.push({
        label: `组件回调 ${propName}（<${tag.tag}>）→${names.join('、')}`,
        names,
        file: ctx.abs,
        rangeStart: null,
        rangeEnd: null,
      })
    }
  }
  return entries
}

function lifecycleEntries(ctx) {
  const entries = []
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && LIFECYCLE_LABELS.has(node.expression.text)) {
      const hook = node.expression.text
      const names = new Set()
      const walkArg = (n) => {
        if (ts.isCallExpression(n)) {
          const name = calleeName(n.expression)
          if (name && name !== hook) names.add(name)
        }
        ts.forEachChild(n, walkArg)
      }
      for (const arg of node.arguments) walkArg(arg)
      entries.push({
        label: LIFECYCLE_LABELS.get(hook),
        names: [...names],
        file: ctx.abs,
        rangeStart: node.getStart(ctx.sf),
        rangeEnd: node.getEnd(),
      })
    }
    ts.forEachChild(node, visit)
  }
  visit(ctx.sf)
  return entries
}

function functionCalls(fn) {
  const calls = new Set()
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const name = calleeName(node.expression)
      if (name) calls.add(name)
    }
    ts.forEachChild(node, visit)
  }
  visit(fn.node)
  return [...calls]
}

/* ───────────────────────────── 单页分析 ───────────────────────────── */

function analyzePage(route, title) {
  const routeFile = path.join(MP_SRC, `${route}.vue`)
  const dir = path.dirname(routeFile)
  // 路由目录内可能共存多个页面（如 pages/order/confirm.vue 与 list.vue）：
  // 仅纳入从该页 .vue 沿本地 import 可达、且位于同目录下的文件，避免跨页重复归属。
  const owned = new Set()
  const queue = [routeFile]
  while (queue.length > 0) {
    const abs = queue.shift()
    if (owned.has(abs) || !fs.existsSync(abs)) continue
    owned.add(abs)
    const ctx = loadFile(abs)
    for (const imp of ctx.imports.values()) {
      if (!imp.target) continue
      if (path.dirname(imp.target) === dir || imp.target.startsWith(`${dir}${path.sep}`)) {
        queue.push(imp.target)
      }
    }
  }
  const pageFiles = listSourceFiles(dir).filter((abs) => owned.has(abs))
  if (pageFiles.length === 0) pageFiles.push(routeFile)
  const entries = []
  for (const abs of pageFiles) {
    const ctx = loadFile(abs)
    if (ctx.isVue) entries.push(...templateEntries(ctx))
    entries.push(...lifecycleEntries(ctx))
  }
  const guarded = pageFiles.some((abs) => loadFile(abs).raw.includes('usePageGuard('))

  const funcsByName = new Map()
  const aliasesByName = new Map()
  for (const abs of pageFiles) {
    const ctx = loadFile(abs)
    for (const fn of ctx.funcs) {
      if (!funcsByName.has(fn.name)) funcsByName.set(fn.name, [])
      funcsByName.get(fn.name).push(fn)
    }
    for (const a of ctx.aliases) {
      if (!aliasesByName.has(a.name)) aliasesByName.set(a.name, [])
      aliasesByName.get(a.name).push(a.target)
    }
  }
  const reachCache = new Map()
  const reachableFromEntry = (entry) => {
    const cacheKey = `${entry.file}::${entry.label}`
    if (reachCache.has(cacheKey)) return reachCache.get(cacheKey)
    const seen = new Set()
    const queue = [...entry.names]
    while (queue.length > 0) {
      const name = queue.shift()
      if (seen.has(name)) continue
      seen.add(name)
      for (const fn of funcsByName.get(name) ?? []) {
        for (const called of functionCalls(fn)) queue.push(called)
      }
      for (const target of aliasesByName.get(name) ?? []) {
        if (!seen.has(target)) queue.push(target)
      }
    }
    reachCache.set(cacheKey, seen)
    return seen
  }

  const sites = []
  for (const abs of pageFiles) {
    const ctx = loadFile(abs)
    sites.push(...collectSites(ctx))
  }
  for (const site of sites) {
    const labels = []
    for (const entry of entries) {
      const reached = reachableFromEntry(entry)
      let hit = reached.has(site.owner)
      if (!hit && site.owner === '<module>' && entry.rangeStart !== null && entry.file === site.ctx.abs) {
        hit = site.start >= entry.rangeStart && site.end <= entry.rangeEnd
      }
      if (hit) {
        if (!labels.includes(entry.label)) labels.push(entry.label)
      }
    }
    site.interactions = labels.length > 0 ? labels : [`模块函数 ${site.owner}（未匹配到模板/生命周期入口）`]
    site.page = route
  }
  sites.sort((a, b) => (a.ctx.rel === b.ctx.rel ? a.line - b.line : a.ctx.rel.localeCompare(b.ctx.rel)))
  return { route, title, dir, pageFiles, entries, sites, guarded }
}

/* ───────────────────────────── 全局调用点 ───────────────────────────── */

function analyzeGlobal() {
  const routes = loadRoutes()
  const routeDirs = new Set(
    routes.map((r) => path.resolve(PAGES_DIR, r.route.replace(/^pages\//, '').replace(/\/[^/]+$/, ''))),
  )
  const allFiles = listSourceFiles(MP_SRC).filter((abs) => {
    const r = toPosix(abs)
    if (r.includes('/src/request/')) return false
    if (routeDirs.has(path.resolve(path.dirname(abs))) || [...routeDirs].some((d) => abs.startsWith(`${d}${path.sep}`))) {
      return false
    }
    return true
  })
  const sites = []
  for (const abs of allFiles) {
    const ctx = loadFile(abs)
    const found = collectSites(ctx, { allowPropertyRequest: true })
    for (const site of found) {
      site.interactions = [`全局/会话层（模块函数 ${site.owner}，非页面模板交互）`]
      site.page = null
      sites.push(site)
    }
  }
  sites.sort((a, b) => (a.ctx.rel === b.ctx.rel ? a.line - b.line : a.ctx.rel.localeCompare(b.ctx.rel)))
  return sites
}

/* ───────────────────────────── 页面路由读取 ───────────────────────────── */

function loadRoutes() {
  const json = JSON.parse(fs.readFileSync(PAGES_JSON, 'utf8'))
  return (json.pages ?? []).map((p) => ({
    route: p.path,
    title: p.style?.navigationBarTitleText ?? p.path,
  }))
}

/* ───────────────────────────── 自检与输出 ───────────────────────────── */

function parseAicoreUncovered() {
  if (!fs.existsSync(COVERAGE_MD)) return []
  const rows = []
  const re = /^\|\s*(\d+)\s*\|\s*aicore\s*\|\s*(GET|POST|PUT|DELETE|PATCH)\s*\|\s*`([^`]+)`\s*\|[^|]*\|\s*[^|]*\|\s*\*\*未覆盖\*\*\s*\|\s*([^|]*)\|/
  for (const line of fs.readFileSync(COVERAGE_MD, 'utf8').split(/\r?\n/)) {
    const m = re.exec(line)
    if (m) rows.push({ no: m[1], method: m[2], path: m[3], reason: m[4].trim() })
  }
  return rows
}

function main() {
  initEndpoints()
  const routes = loadRoutes()
  const pages = routes.map((r) => analyzePage(r.route, r.title))
  const globals = analyzeGlobal()

  const problems = [...endpointProblems]
  for (const page of pages) {
    for (const site of page.sites) {
      if (!site.path) {
        problems.push(
          `未解析接口路径：${site.ctx.rel}:${site.line}（${site.callText ?? '?'}，owner=${site.owner}）`,
        )
      }
      if (site.unresolvedEndpoint) {
        problems.push(`未找到 api-client 端点：${site.unresolvedEndpoint}（${site.ctx.rel}:${site.line}）`)
      }
    }
  }
  for (const site of globals) {
    if (!site.path) problems.push(`全局调用点路径未解析：${site.ctx.rel}:${site.line}（${site.callText}）`)
  }

  const allSites = [...pages.flatMap((p) => p.sites), ...globals]
  for (const key of EXPECTED_BUSINESS_BRANCHES.keys()) {
    const [method, ...rest] = key.split(' ')
    const pathKey = rest.join(' ')
    if (!allSites.some((s) => s.method === method && s.path === pathKey)) {
      problems.push(`预期业务分支映射未命中任何调用点：${key}`)
    }
  }

  // 路由目录审计：index.vue 未在 pages.json 注册时单列说明
  const registeredDirs = new Set(
    routes.map((r) => path.resolve(PAGES_DIR, r.route.replace(/^pages\//, '').replace(/\/[^/]+$/, ''))),
  )
  const unregistered = []
  for (const abs of listSourceFiles(PAGES_DIR)) {
    if (!abs.endsWith('index.vue')) continue
    const dir = path.resolve(path.dirname(abs))
    if (!registeredDirs.has(dir)) unregistered.push(rel(abs))
  }

  // 未纳入项：uni.uploadFile / uni.chooseImage 自动盘点
  const uploadSites = []
  const chooseSites = []
  for (const abs of listSourceFiles(PAGES_DIR)) {
    const ctx = loadFile(abs)
    const lines = ctx.script.split(/\r?\n/)
    lines.forEach((line, idx) => {
      if (/uni\.uploadFile\s*\(/.test(line)) uploadSites.push(`${ctx.rel}:${ctx.baseLine + idx + 1}`)
      if (/uni\.chooseImage\s*\(/.test(line)) chooseSites.push(`${ctx.rel}:${ctx.baseLine + idx + 1}`)
    })
  }

  const aicore = parseAicoreUncovered()
  for (const row of aicore) {
    const isOcrTask = /^\/aicore\/(ocr\/tasks|tasks)\//.test(row.path)
    const hits = allSites.filter((s) => s.method === row.method && s.path === row.path)
    if (isOcrTask && hits.length === 0) {
      problems.push(`perf/COVERAGE.md 的 aicore 未覆盖接口未进入清单：${row.method} ${row.path}`)
    }
  }

  if (problems.length > 0) {
    console.error('[inventory] 自检失败，未写入清单：')
    for (const p of problems) console.error(`  - ${p}`)
    process.exit(1)
  }

  const totalPageRows = pages.reduce((n, p) => n + p.sites.length, 0)
  const total = totalPageRows + globals.length

  /* ── 生成 Markdown ── */
  const out = []
  out.push('# 小程序端「页面 × 交互项 × 接口」静态清单（PRD34 R3 / 任务 4.1）')
  out.push('')
  out.push('> 本文件由 `node scripts/extract-miniprogram-inventory.mjs` 根据当前源码自动生成，**请勿手工修改**。')
  out.push('> 口径：路由取自 `apps/miniprogram/src/pages.json`；接口取自页面源码对 `src/request` 统一出口的实际调用点与 `@minsheng/api-client` 端点函数调用点；')
  out.push('> 交互项取自 Vue 模板事件、小程序/组件生命周期与组件回调的静态调用图。调用图无法归属时如实列为「模块函数 …（未匹配到模板/生命周期入口）」。')
  out.push('> 实测结果列留待全流程验收填写；「预期业务分支」列只标注页面源码显式处理的预期 4xx 业务分支。')
  out.push('')
  out.push('## 一、计数总览（脚本终端计数与本表一致）')
  out.push('')
  out.push(`- 路由：**${pages.length}** 条（\`pages.json\` 的 \`pages\` 数组）`)
  out.push(`- 页面调用点条目：**${totalPageRows}**`)
  out.push(`- 全局/会话层调用点条目：**${globals.length}**`)
  out.push(`- **合计：${total}**`)
  out.push('')
  out.push('| 页面 | 标题 | 路由 | 调用点条目 | 交互项入口数 |')
  out.push('|---|---|---|---:|---:|')
  pages.forEach((page) => {
    out.push(
      `| ${md(page.title)} | ${md(page.title)} | \`${page.route}\` | ${page.sites.length} | ${page.entries.length} |`,
    )
  })
  out.push(`| 全局/会话层 | 会话令牌换发 | （非页面） | ${globals.length} | ${globals.length} |`)
  out.push(`| **合计** |  |  | **${total}** |  |`)
  out.push('')
  out.push('## 二、逐页清单（页面 × 交互项 × 接口）')
  out.push('')

  let pageNo = 0
  for (const page of pages) {
    pageNo += 1
    out.push(`### ${pageNo}. ${page.title}（\`/${page.route}\`）`)
    out.push('')
    out.push(`- 条目数：**${page.sites.length}**；交互入口：**${page.entries.length}**`)
    out.push('- 预期业务分支中的通用项：页面守卫开启时，未登录/令牌失效由统一请求层与路由守卫处理为 `401 + 2001`（守卫回登录页）。')
    out.push('')
    if (page.sites.length === 0) {
      out.push('本页无 `src/request` / `@minsheng/api-client` 调用点（纯本地交互或仅导航）。')
      out.push('')
      continue
    }
    out.push('| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |')
    out.push('|---:|---|---|---|---|---|---|')
    page.sites.forEach((site, idx) => {
      const expected = []
      if (page.guarded) expected.push(AUTH_GUARD_EXPECTED)
      const key = `${site.method} ${site.path}`
      if (EXPECTED_BUSINESS_BRANCHES.has(key)) expected.push(EXPECTED_BUSINESS_BRANCHES.get(key))
      out.push(
        `| ${idx + 1} | ${md(site.interactions.join('；'))} | ${site.method} | \`${site.path}\` | \`${site.ctx.rel}:${site.line}\` · ${md(`\`${site.callText}\``)} | ${md(expected.length ? expected.join('；') : '—')} | 待验收 |`,
      )
    })
    out.push('')
  }

  out.push('## 三、全局/会话层调用点（非页面交互，单列）')
  out.push('')
  if (globals.length === 0) {
    out.push('无。')
  } else {
    out.push('| 序号 | 交互项（触发入口） | 方法 | 接口（契约路径） | 调用点（文件:行 · 调用表达式） | 预期业务分支（预期码/理由） | 实测结果（可用性） |')
    out.push('|---:|---|---|---|---|---|---|')
    globals.forEach((site, idx) => {
      out.push(
        `| ${idx + 1} | ${md(site.interactions.join('；'))} | ${site.method} | \`${site.path}\` | \`${site.ctx.rel}:${site.line}\` · ${md(`\`${site.callText}\``)} | — | 待验收 |`,
      )
    })
  }
  out.push('')

  out.push('## 四、`perf/COVERAGE.md` 中 aicore 5 条未覆盖接口对照')
  out.push('')
  out.push('> 只读对照，不修改 `perf/COVERAGE.md` 与任何测试夹具。')
  out.push('')
  out.push('| # | 方法 | 接口 | COVERAGE 状态 | 是否进入本清单 | 说明 |')
  out.push('|---:|---|---|---|---|---|')
  for (const row of aicore) {
    const hits = allSites.filter((s) => s.method === row.method && s.path === row.path)
    const pagesHit = [...new Set(hits.map((s) => s.page ?? '全局/会话层'))]
    out.push(
      `| ${row.no} | ${row.method} | \`${row.path}\` | **未覆盖**（${md(row.reason)}） | ${hits.length > 0 ? `是（${hits.length} 条：${md(pagesHit.join('、'))}）` : '否'} | ${hits.length > 0 ? '小程序页面实际调用点已列入本清单；压测覆盖状态仍以 `perf/COVERAGE.md` 为准。' : '小程序页面无调用点（视觉审核工作台等非小程序端功能），不在本清单范围。'} |`,
    )
  }
  out.push('')

  out.push('## 五、未纳入项及原因')
  out.push('')
  out.push('1. **未注册页面**：' + (unregistered.length ? unregistered.map((f) => `\`${f}\``).join('、') + ' 不在 `pages.json` 的 15 条路由中，未计入清单。' : '无。'))
  out.push(`2. **测试文件**：\`*.spec.ts\`、\`*.test.ts\`、\`test-fixtures.ts\` 为单测/夹具文件，不是运行期调用点，已排除。`)
  out.push(
    `3. **文件直传与本地选图**：${uploadSites.length ? uploadSites.map((s) => `\`${s}\``).join('、') + ' 使用 `uni.uploadFile` 直传签发上传地址（动态 URL，不是 `src/request` 调用点）' : '无 `uni.uploadFile`'}；${chooseSites.length ? chooseSites.map((s) => `\`${s}\``).join('、') + ' 使用 `uni.chooseImage`（本地能力，无接口）' : '无 `uni.chooseImage`'}。`,
  )
  out.push('4. **请求层内部实现**：`apps/miniprogram/src/request/index.ts` 对 `apiRequest` 的包装、`src/request/transport.ts` 对 `uni.request` 的适配是统一出口自身实现，不是页面调用点，未计入。')
  out.push('5. **未调用端点**：`@minsheng/api-client` 中未被小程序页面调用的端点（如 `aicore` 视觉审核工作台相关接口）不是实际调用点，未计入；`perf/COVERAGE.md` 中的 5 条 aicore 未覆盖接口对照见第四节。')
  out.push('6. **组件内部 emit**：仅触发页面跳转/本地状态、不调用接口的 `emit` 不计为接口条目；其对应的父组件事件若触发接口，已按父组件交互项列出。')
  out.push('')
  out.push('## 六、生成与校验命令')
  out.push('')
  out.push('```bash')
  out.push('node scripts/extract-miniprogram-inventory.mjs')
  out.push('npx --no-install openspec validate add-handover-package-and-perf-dashboard --strict')
  out.push('```')
  out.push('')
  out.push(`> 生成脚本自检：路由 ${pages.length} / 页面条目 ${totalPageRows} / 全局条目 ${globals.length} / 合计 ${total}；脚本终端计数与本文件数据行数一致。`)
  out.push('')

  const content = out.join('\n')
  fs.mkdirSync(path.dirname(OUT_MD), { recursive: true })
  fs.writeFileSync(OUT_MD, content, 'utf8')

  // 写后自检：数据行数
  const dataRows = content
    .split(/\r?\n/)
    .filter((line) => /^\| \d+ \|/.test(line) && /\| 待验收 \|$/.test(line)).length
  if (dataRows !== total) {
    console.error(`[inventory] 自检失败：文件数据行 ${dataRows} ≠ 脚本计数 ${total}`)
    process.exit(1)
  }

  console.log(`[inventory] 路由：${pages.length} 条（pages.json）`)
  console.log(`[inventory] 页面调用点条目：${totalPageRows}`)
  console.log(`[inventory] 全局/会话层条目：${globals.length}`)
  console.log(`[inventory] 合计：${total}`)
  console.log('[inventory] 按页：' + pages.map((p) => `${p.route}=${p.sites.length}`).join('，'))
  console.log(`[inventory] 交互入口：${pages.reduce((n, p) => n + p.entries.length, 0)} 个`)
  console.log(`[inventory] 自检：清单数据行=${dataRows}，与脚本计数一致`)
  console.log(`[inventory] 输出：${rel(OUT_MD)}`)
}

main()
