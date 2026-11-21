#!/usr/bin/env node
/**
 * 微服务目录分层校验器 —— 把 07 号规范 §6 的 G-01…G-18 变成机械检查。
 * 规则唯一来源:docs/agent-sdlc-standard/docs/07-微服务工程目录分层规范.md §6(逐条照抄,不增删改语义)。
 * 实现:正则 + 轻量词法 —— 先把注释、字符串、字符字面量内容抹成空格(偏移与换行不变),再做括号配对扫描;不引入 Java 解析器、不引入任何 npm 依赖。
 * 用到的 node 内置模块:fs / path / process / child_process(仅 --staged 调 git)。
 * 口径澄清(依据 07 号 §6.1 C-1/C-2/C-3,例外严格按条文收窄,不扩散):
 * C-1(G-08):pojo/entity 下的类允许无参构造与属性访问器(getter/setter),不计入 G-08 的非 static 实例方法统计;除访问器与构造器外,pojo/ 下仍不得出现业务方法(例外只对 pojo/entity 生效,pojo/{bo,dto,vo} 不放行)。
 * C-2(G-09):@RestControllerAdvice 类内返回 Envelope<Object> 的方法属统一错误出口,其类型参数不参与 G-09 判定;例外仅限该注解类内部,其他位置 Envelope<T> 的 T 仍须以 View 结尾,PageResult<T> 一律照判。
 * C-3(G-10):@RequestBody 参数类型须以 Body 或 Request 结尾(仅放宽后缀集合,其他判定不变)。
 * 范围:只扫 services/<svc>/src/main/java 下的 .java 与 services/<svc>/pom.xml(G-16);_common 只跑 G-16(§7.3)、gateway 只跑 G-16/G-17(§5 第 7 条 + §7.2),
 * 跳过原因写 stderr;其余服务全量跑 G-01…G-18。文本输出每行 "<规则号> <相对路径>:<行号> <说明>",末行 LAYERING_CHECK ...;退出码 0/1/2。
 * services= 本次实际检查的服务数;files= 本次实际读取的文件数(.java + pom.xml);exempted= 被基线豁免的违规条数;baselineEntries= 命中的基线条目数(service+rule+path 去重,一条基线可覆盖多条违规)。
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { execFileSync } from 'node:child_process'
import os from 'node:os'
/** G-01 顶层允许目录。 */
const ALLOWED_TOP_DIRS = ['application', 'config', 'controller', 'domain', 'infrastructure', 'repository', 'pojo']
/** G-02 顶层禁止目录。 */
const FORBIDDEN_TOP_DIRS = ['service', 'mapper', 'handler', 'interceptor']
/** G-11 pojo/entity/ 禁止类名后缀。 */
const ENTITY_BANNED_SUFFIX = ['View', 'Body', 'Result', 'Summary', 'Outcome', 'Item']
/** G-17 单数白名单(以 s 结尾但非复数):status 状态 / business 业务 / address 地址 / process 流程 / access 访问 / analysis 分析 /
 *  alias 别名 / canvas 画布 / redis Redis 产品名 / ops 运营缩写(07 号 §7.2 已把 gateway 的 ops 包定为规范)。 */
const SINGULAR_ALLOW = new Set(['status', 'business', 'address', 'process', 'access', 'analysis', 'alias', 'canvas', 'redis', 'ops'])
/** G-16 禁依赖关键字。 */
const FORBIDDEN_POM_DEPS = ['lombok', 'mapstruct', 'swagger-annotations']
const DEFAULT_BASELINE = 'docs/agent-sdlc-standard/layering-baseline.json'
const USAGE = [
  '用法:node scripts/check-java-layering.mjs [选项]',
  '  --service <name>   只检查 services/<name>',
  '  --all              检查全部(默认)',
  '  --staged           以 git 暂存区文件清单为准(用于 pre-commit),只报与暂存文件相关的违规',
  '  --json             输出 JSON(services / files / violations / exempted 四个字段)',
  '  --baseline <path>  豁免清单路径,默认 ' + DEFAULT_BASELINE,
  '  --root <path>      仓库根,默认 process.cwd()',
].join('\n')
class UsageError extends Error {}

// ── 文本与词法工具 ───────────────────────────────────────────────────────────
function readText(p) {
  const t = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t
}
const isSpace = (c) => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f'
/** 注释 / 字符串 / 字符字面量的内容抹成空格(换行保留,长度与偏移不变)。 */
function stripNoise(src) {
  const out = src.split('')
  const blank = (k) => { if (src[k] !== '\n') out[k] = ' ' }
  let state = 'code'
  let i = 0
  while (i < src.length) {
    const c = src[i]
    const d = src[i + 1]
    if (state === 'line') { if (c === '\n') state = 'code'; else blank(i); i += 1; continue }
    if (state === 'block') {
      if (c === '*' && d === '/') { blank(i); blank(i + 1); state = 'code'; i += 2; continue }
      blank(i); i += 1; continue
    }
    if (state === 'text') {
      if (c === '"' && d === '"' && src[i + 2] === '"') { blank(i); blank(i + 1); blank(i + 2); state = 'code'; i += 3; continue }
      blank(i); i += 1; continue
    }
    if (state === 'str') {
      if (c === '\\') { blank(i); blank(i + 1); i += 2; continue }
      if (c === '"') state = 'code'
      blank(i); i += 1; continue
    }
    if (state === 'chr') {
      if (c === '\\') { blank(i); blank(i + 1); i += 2; continue }
      if (c === "'") state = 'code'
      blank(i); i += 1; continue
    }
    if (c === '/' && d === '/') { blank(i); blank(i + 1); state = 'line'; i += 2; continue }
    if (c === '/' && d === '*') { blank(i); blank(i + 1); state = 'block'; i += 2; continue }
    if (c === '"' && d === '"' && src[i + 2] === '"') { blank(i); blank(i + 1); blank(i + 2); state = 'text'; i += 3; continue }
    if (c === '"') { blank(i); state = 'str'; i += 1; continue }
    if (c === "'") { blank(i); state = 'chr'; i += 1; continue }
    i += 1
  }
  return out.join('')
}
function buildLineIndex(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') starts.push(i + 1)
  return starts
}
function makeLineAt(starts) {
  return (offset) => {
    let lo = 0
    let hi = starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= offset) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  }
}
/** openIdx 处的 '(' 返回配对 ')' 的位置(找不到返回 to)。 */
function skipParens(text, openIdx, to) {
  let depth = 0
  for (let i = openIdx; i < to; i += 1) {
    if (text[i] === '(') depth += 1
    else if (text[i] === ')') { depth -= 1; if (depth === 0) return i }
  }
  return to
}
/** openIdx 处的 '{' 返回配对 '}' 的位置(找不到返回 to - 1)。 */
function matchBrace(text, openIdx, to) {
  let depth = 0
  for (let i = openIdx; i < to; i += 1) {
    if (text[i] === '{') depth += 1
    else if (text[i] === '}') { depth -= 1; if (depth === 0) return i }
  }
  return to - 1
}
/** 泛型实参列表(按顶层逗号切)。 */
function genericArgs(typeText) {
  const open = typeText.indexOf('<')
  if (open < 0) return []
  let depth = 0
  let end = -1
  for (let i = open; i < typeText.length; i += 1) {
    if (typeText[i] === '<') depth += 1
    else if (typeText[i] === '>') { depth -= 1; if (depth === 0) { end = i; break } }
  }
  if (end < 0) return []
  const args = []
  let d = 0
  let cur = ''
  for (const c of typeText.slice(open + 1, end)) {
    if (c === '<') d += 1
    if (c === '>') d -= 1
    if (c === ',' && d === 0) { args.push(cur.trim()); cur = '' } else cur += c
  }
  if (cur.trim()) args.push(cur.trim())
  return args
}
/** 类型文本 → 最内层简单类型名(List<BindingView> → BindingView)。 */
function innermostName(typeText) {
  let t = String(typeText || '').trim().replace(/^final\s+/, '').replace(/^@[\w.]+\s*/, '')
  if (t.startsWith('?')) t = t.replace(/^\?\s*(extends|super)?\s*/, '')
  const args = genericArgs(t)
  if (args.length > 0) return innermostName(args[0])
  const bare = t.replace(/\[\s*\]/g, '').trim().split('.')
  return bare[bare.length - 1].trim()
}
const endsWithAny = (name, suffixes) => suffixes.some((s) => name.endsWith(s))

// ── Java 轻量解析 ────────────────────────────────────────────────────────────
const MODIFIER_RE = /^(public|protected|private|static|final|abstract|synchronized|default|native|strictfp|transient|volatile)\b/
/** 扫描 [from,to) 内的成员:类型、方法、字段。 */
function scanMembers(text, from, to, lineAt) {
  const members = []
  let i = from
  while (i < to) {
    const c = text[i]
    if (c === ';' || c === '}' || c === '{' || isSpace(c)) { i += 1; continue }
    const annotations = []
    const modifiers = []
    let isStatic = false
    for (;;) {
      while (i < to && isSpace(text[i])) i += 1
      if (text[i] !== '@') break
      const am = /^@\s*([\w.]+)/.exec(text.slice(i, i + 300))
      if (!am) break
      annotations.push(am[1])
      i += am[0].length
      while (i < to && isSpace(text[i])) i += 1
      if (text[i] === '(') i = skipParens(text, i, to) + 1
    }
    for (;;) {
      while (i < to && isSpace(text[i])) i += 1
      const mm = MODIFIER_RE.exec(text.slice(i, i + 20))
      if (!mm) break
      modifiers.push(mm[1])
      if (mm[1] === 'static') isStatic = true
      i += mm[1].length
    }
    const declStart = i
    const line = lineAt(declStart)
    const typeKw = /^(class|interface|enum|record)\b/.exec(text.slice(i, i + 12))
    if (typeKw) {
      i += typeKw[1].length
      while (i < to && isSpace(text[i])) i += 1
      const nm = /^[\w$]+/.exec(text.slice(i, i + 100))
      const name = nm ? nm[0] : '(unknown)'
      if (nm) i += nm[0].length
      while (i < to && isSpace(text[i])) i += 1
      if (text[i] === '(') i = skipParens(text, i, to) + 1
      while (i < to && text[i] !== '{' && text[i] !== ';') i += 1
      let bodyFrom = -1
      let bodyTo = -1
      if (text[i] === '{') { bodyTo = matchBrace(text, i, to); bodyFrom = i + 1; i = bodyTo + 1 }
      members.push({ kind: 'type', typeKind: typeKw[1], name, annotations, modifiers, static: isStatic, line, bodyFrom, bodyTo, members: [] })
      continue
    }
    let j = i
    let parenAt = -1
    while (j < to) {
      const ch = text[j]
      if (ch === '(') { parenAt = j; break }
      if (ch === ';' || ch === '{' || ch === '=') break
      j += 1
    }
    if (parenAt < 0) {
      let k = j
      let depth = 0
      while (k < to) {
        const ch = text[k]
        if (ch === '{') depth += 1
        else if (ch === '}') { if (depth === 0) break; depth -= 1 } else if (ch === ';' && depth === 0) break
        k += 1
      }
      members.push({ kind: 'field', name: '', annotations, modifiers, static: isStatic, line, text: text.slice(declStart, Math.min(k, to)) })
      i = k + 1
      continue
    }
    const declText = text.slice(i, parenAt).trim()
    const parenEnd = skipParens(text, parenAt, to)
    const params = text.slice(parenAt + 1, parenEnd)
    const nameMatch = /([\w$]+)\s*$/.exec(declText)
    const name = nameMatch ? nameMatch[1] : '(unknown)'
    const returnType = nameMatch ? declText.slice(0, declText.length - nameMatch[0].length).trim() : ''
    let k = parenEnd + 1
    while (k < to && text[k] !== '{' && text[k] !== ';') k += 1
    const hasBody = text[k] === '{'
    const bodyTo = hasBody ? matchBrace(text, k, to) : -1
    i = hasBody ? bodyTo + 1 : k + 1
    members.push({ kind: 'method', name, returnType, params, annotations, modifiers, static: isStatic, isCtor: returnType === '', hasBody, line, bodyFrom: hasBody ? k + 1 : -1, bodyTo })
  }
  return members
}
function packageOf(text) {
  const m = /^[ \t]*package\s+([\w.]+)\s*;/m.exec(text)
  return m ? m[1] : ''
}
function importsOf(text, lineAt) {
  const list = []
  const re = /^[ \t]*import\s+(static\s+)?([\w.*]+)\s*;/gm
  let m
  while ((m = re.exec(text)) !== null) list.push({ name: m[2], isStatic: Boolean(m[1]), line: lineAt(m.index) })
  return list
}
/** 顶层声明起点:最后一个 package / import 语句之后。 */
function declarationsStart(text) {
  let idx = 0
  const re = /^[ \t]*(?:package|import)\s+[\w.*\s]+;/gm
  let m
  while ((m = re.exec(text)) !== null) idx = m.index + m[0].length
  return idx
}
function parseJavaFile(absPath, relPath, service, layer, subPath) {
  const text = stripNoise(readText(absPath))
  const lineAt = makeLineAt(buildLineIndex(text))
  const types = scanMembers(text, declarationsStart(text), text.length, lineAt).filter((m) => m.kind === 'type')
  for (const t of types) t.members = t.bodyFrom >= 0 ? scanMembers(text, t.bodyFrom, t.bodyTo, lineAt) : []
  return { absPath, relPath, service, layer, subPath, pkg: packageOf(text), imports: importsOf(text, lineAt), types, text, lineAt }
}

// ── 文件与服务扫描 ───────────────────────────────────────────────────────────
function walkJava(dir) {
  const out = []
  const stack = [dir]
  while (stack.length > 0) {
    const cur = stack.pop()
    for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
      const p = path.join(cur, e.name)
      if (e.isDirectory()) stack.push(p)
      else if (e.name.endsWith('.java')) out.push(p)
    }
  }
  return out.sort()
}
function findPackageRoot(srcRoot, svc) {
  for (const c of [svc, svc.replace(/^_/, '')]) {
    const p = path.join(srcRoot, 'com', 'msz', c)
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) return p
  }
  return null
}
function applicationFileName(svc) {
  const base = svc.replace(/^_/, '')
  return base.charAt(0).toUpperCase() + base.slice(1) + 'Application.java'
}
const toPosix = (p) => p.split(path.sep).join('/')
function violation(rule, svc, relPath, line, message) {
  return { rule, service: svc, path: relPath, line: line || 1, message }
}

// ── 规则实现(G-01 … G-18)───────────────────────────────────────────────────
/** G-01 + G-02:顶层条目允许集合 / 顶层禁止目录。 */
function checkTopLevel(mod, push) {
  const allowedFile = applicationFileName(mod.svc)
  for (const e of fs.readdirSync(mod.pkgRoot, { withFileTypes: true })) {
    const rel = toPosix(path.relative(mod.root, path.join(mod.pkgRoot, e.name)))
    if (e.isDirectory()) {
      if (FORBIDDEN_TOP_DIRS.includes(e.name)) push(violation('G-02', mod.svc, rel, 1, '顶层不得存在 service/mapper/handler/interceptor 目录:' + e.name))
      if (!ALLOWED_TOP_DIRS.includes(e.name)) push(violation('G-01', mod.svc, rel, 1, '顶层条目不在允许集合:' + e.name + '(仅允许 ' + ALLOWED_TOP_DIRS.join('|') + '|' + allowedFile + ')'))
      continue
    }
    if (e.name !== allowedFile) push(violation('G-01', mod.svc, rel, 1, '顶层条目不在允许集合:' + e.name + '(仅允许七个顶层包与 ' + allowedFile + ')'))
  }
}
/** G-03:controller/ 包根下每个类必带 @RestController / @RestControllerAdvice(controller/support/ 除外)。 */
function checkG03(mod, push) {
  for (const f of mod.files) {
    if (f.subPath !== 'controller') continue
    for (const t of f.types) {
      if (t.annotations.includes('RestController') || t.annotations.includes('RestControllerAdvice')) continue
      push(violation('G-03', mod.svc, f.relPath, t.line, 'controller/ 下的类 ' + t.name + ' 缺 @RestController / @RestControllerAdvice,且不在 controller/support/'))
    }
  }
}
/** G-04 / G-05 / G-06 / G-12:分层 import 越界。 */
function checkImportBoundary(mod, push, rule, layers, forbidden, label) {
  const prefix = 'com.msz.' + mod.svc + '.'
  for (const f of mod.files) {
    if (!layers.includes(f.layer)) continue
    for (const im of f.imports) {
      if (!im.name.startsWith(prefix)) continue
      if (!forbidden.includes(im.name.slice(prefix.length).split('.')[0])) continue
      push(violation(rule, mod.svc, f.relPath, im.line, label + ' 不得 import ' + forbidden.join('|') + ':' + im.name))
    }
  }
}
/** G-07:repository/ 下接口名必须以 Mapper 结尾(支撑类与 MyBatis 插件不参与)。 */
function checkG07(mod, push) {
  for (const f of mod.files) {
    if (f.layer !== 'repository') continue
    for (const t of f.types) {
      if (t.typeKind !== 'interface' || t.name.endsWith('Mapper')) continue
      push(violation('G-07', mod.svc, f.relPath, t.line, 'repository/ 下的接口 ' + t.name + ' 未以 Mapper 结尾'))
    }
  }
}
/** C-1 属性访问器:pojo/entity 下 getXxx()/isXxx() 无参非 void,或 setXxx(v) 单参(参数按顶层逗号切)。 */
const argCount = (m) => splitTopLevel(m.params).filter((p) => p.trim() !== '').length
const isAccessor = (m) => m.kind === 'method' && !m.static && !m.isCtor && (/^set[A-Z]/.test(m.name) ? argCount(m) === 1
  : /^(get|is)[A-Z]/.test(m.name) && argCount(m) === 0 && m.returnType.trim() !== '' && m.returnType.trim() !== 'void')
/** G-08:pojo/ 下类型不含非 static 实例方法(record 派生方法与构造器除外;pojo/entity 另按 C-1 放行访问器)。 */
function checkG08(mod, push) {
  for (const f of mod.files) {
    if (f.layer !== 'pojo') continue
    for (const t of f.types) {
      const bad = (t.members || []).filter((m) => m.kind === 'method' && !m.static && !m.isCtor && !(f.subPath === 'pojo/entity' && isAccessor(m)))
      if (bad.length === 0) continue
      const names = bad.slice(0, 6).map((m) => m.name + '()').join(', ')
      push(violation('G-08', mod.svc, f.relPath, bad[0].line, 'pojo/ 下类型 ' + t.name + ' 含非 static 实例方法:' + names + (bad.length > 6 ? ' 等共 ' + bad.length + ' 个' : '')))
    }
  }
}
/** G-09:Envelope<...> / PageResult<...> 的类型参数必须以 View 结尾。 */
function checkG09(mod, push) {
  const re = /(Envelope|PageResult)\s*</g
  for (const f of mod.files) {
    re.lastIndex = 0
    const advice = f.types.filter((t) => t.annotations.includes('RestControllerAdvice') && t.bodyFrom >= 0).map((t) => [t.bodyFrom, t.bodyTo]); let m
    while ((m = re.exec(f.text)) !== null) {
      const lt = m.index + m[0].length - 1
      let depth = 0
      let end = -1
      for (let i = lt; i < f.text.length; i += 1) {
        const c = f.text[i]
        if (c === '<') depth += 1
        else if (c === '>') { depth -= 1; if (depth === 0) { end = i; break } } else if (c === ';' || c === '{' || c === '}') break
      }
      if (end < 0) continue
      for (const arg of genericArgs(f.text.slice(lt, end + 1))) {
        const inner = innermostName(arg)
        if (!inner || inner.endsWith('View')) continue
        if (m[1] === 'Envelope' && inner === 'Object' && advice.some(([a, b]) => m.index > a && m.index < b)) continue
        push(violation('G-09', mod.svc, f.relPath, f.lineAt(m.index), m[1] + '<' + arg + '> 的类型参数 ' + inner + ' 未以 View 结尾'))
      }
    }
  }
}
/** 去掉参数上的注解(含其括号实参),得到 "类型 名称"。 */
function stripAnnotations(paramText) {
  return paramText.replace(/@\s*[\w.]+(\s*\.\s*[\w]+)*/g, ' ').replace(/\([^()]*\)/g, ' ').replace(/\s+/g, ' ').trim()
}
/** 顶层逗号切分(括号 / 尖括号 / 方括号内部不切)。 */
function splitTopLevel(text) {
  const out = []
  let depth = 0
  let cur = ''
  for (const c of text) {
    if (c === '(' || c === '<' || c === '[') depth += 1
    if (c === ')' || c === '>' || c === ']') depth -= 1
    if (c === ',' && depth === 0) { out.push(cur); cur = '' } else cur += c
  }
  if (cur.trim()) out.push(cur)
  return out
}
/** G-10:@RequestBody 参数类型必须以 Body 或 Request 结尾(07 号 §6.1 C-3)。 */
function checkG10(mod, push) {
  for (const f of mod.files) {
    for (const t of f.types) {
      for (const m of t.members || []) {
        if (m.kind !== 'method' || !m.params.includes('@RequestBody')) continue
        for (const rawParam of splitTopLevel(m.params)) {
          if (!rawParam.includes('@RequestBody')) continue
          const parts = stripAnnotations(rawParam).split(' ')
          const typeName = innermostName(parts.length >= 2 ? parts.slice(0, -1).join(' ') : parts[0])
          if (endsWithAny(typeName, ['Body', 'Request'])) continue
          push(violation('G-10', mod.svc, f.relPath, m.line, '@RequestBody 参数类型 ' + typeName + ' 未以 Body 或 Request 结尾'))
        }
      }
    }
  }
}
/** G-11:pojo/entity/ 下类名不得以 View|Body|Result|Summary|Outcome|Item 结尾。 */
function checkG11(mod, push) {
  for (const f of mod.files) {
    if (f.subPath !== 'pojo/entity') continue
    for (const t of f.types) {
      if (!endsWithAny(t.name, ENTITY_BANNED_SUFFIX)) continue
      push(violation('G-11', mod.svc, f.relPath, t.line, 'pojo/entity/ 下类名 ' + t.name + ' 不得以 ' + ENTITY_BANNED_SUFFIX.join('|') + ' 结尾'))
    }
  }
}
/** G-13:全模块简单类名唯一(顶层类型;package-info 不声明类型,不参与)。 */
function checkG13(mod, push) {
  const seen = new Map()
  for (const f of mod.files) {
    for (const t of f.types) {
      if (!seen.has(t.name)) seen.set(t.name, [])
      seen.get(t.name).push({ relPath: f.relPath, line: t.line })
    }
  }
  for (const [name, hits] of seen) {
    if (hits.length < 2) continue
    for (const h of hits) push(violation('G-13', mod.svc, h.relPath, h.line, '简单类名 ' + name + ' 在本模块出现 ' + hits.length + ' 次(违反唯一性)'))
  }
}
/** G-14:每个 @RestController 公有方法返回类型必须是 Envelope<*View> / PageResult<*View> / void。 */
function checkG14(mod, push) {
  for (const f of mod.files) {
    for (const t of f.types) {
      if (!t.annotations.includes('RestController')) continue
      for (const m of t.members || []) {
        if (m.kind !== 'method' || m.isCtor || !m.modifiers.includes('public')) continue
        const rt = m.returnType.replace(/\s+/g, ' ').trim()
        if (rt === 'void') continue
        const outer = /^(Envelope|PageResult)\s*<([\s\S]*)>$/.exec(rt)
        const where = '@RestController ' + t.name + '.' + m.name + '() 返回 ' + rt
        if (!outer) {
          push(violation('G-14', mod.svc, f.relPath, m.line, where + ',既不是 Envelope<*View> / PageResult<*View> 也不是 void'))
          continue
        }
        const inner = innermostName(outer[2])
        if (inner.endsWith('View')) continue
        push(violation('G-14', mod.svc, f.relPath, m.line, where + ',类型参数 ' + inner + ' 未以 View 结尾'))
      }
    }
  }
}
/** G-15:config/ 下类必带 @Configuration / @ConfigurationProperties / @Bean 方法。 */
function checkG15(mod, push) {
  for (const f of mod.files) {
    if (f.layer !== 'config') continue
    for (const t of f.types) {
      if (t.typeKind !== 'class') continue
      const annotated = t.annotations.includes('Configuration') || t.annotations.includes('ConfigurationProperties')
      if (annotated || (t.members || []).some((m) => (m.annotations || []).includes('Bean'))) continue
      push(violation('G-15', mod.svc, f.relPath, t.line, 'config/ 下的类 ' + t.name + ' 缺 @Configuration / @ConfigurationProperties / @Bean 方法'))
    }
  }
}
/** G-16:任一 pom.xml 不出现 lombok / mapstruct / swagger-annotations。 */
function checkG16(root, svc, pomPath, push) {
  if (!fs.existsSync(pomPath)) return
  const text = readText(pomPath)
  const lineAt = makeLineAt(buildLineIndex(text))
  const rel = toPosix(path.relative(root, pomPath))
  for (const dep of FORBIDDEN_POM_DEPS) {
    const m = new RegExp(dep).exec(text)
    if (m) push(violation('G-16', svc, rel, lineAt(m.index), 'pom.xml 出现禁用依赖关键字:' + dep))
  }
}
/** G-17:包名匹配 ^[a-z]+(\.[a-z]+)*$ 且末段不是复数。 */
function checkG17(mod, push) {
  const shape = /^[a-z]+(\.[a-z]+)*$/
  for (const f of mod.files) {
    if (!f.pkg) continue
    if (!shape.test(f.pkg)) {
      push(violation('G-17', mod.svc, f.relPath, 1, '包名 ' + f.pkg + ' 不匹配 ^[a-z]+(\\.[a-z]+)*$(要求全小写字母段)'))
      continue
    }
    const segs = f.pkg.split('.')
    const last = segs[segs.length - 1]
    if (last.endsWith('s') && !last.endsWith('ss') && !SINGULAR_ALLOW.has(last)) push(violation('G-17', mod.svc, f.relPath, 1, '包名末段 ' + last + ' 是复数(要求全小写单数)'))
  }
}
/** G-18:repository/ 下方法返回类型不得是 *View / *Body。 */
function checkG18(mod, push) {
  for (const f of mod.files) {
    if (f.layer !== 'repository') continue
    for (const t of f.types) {
      for (const m of t.members || []) {
        if (m.kind !== 'method' || m.isCtor) continue
        const inner = innermostName(m.returnType)
        if (!inner || (!inner.endsWith('View') && !inner.endsWith('Body'))) continue
        push(violation('G-18', mod.svc, f.relPath, m.line, 'repository/ 下 ' + t.name + '.' + m.name + '() 返回 ' + inner + ',不得返回 *View / *Body'))
      }
    }
  }
}

// ── 服务装配与执行 ───────────────────────────────────────────────────────────
/** 各服务适用的规则子集(07 号 §7.2 / §7.3)。 */
function rulesForService(svc) {
  if (svc === '_common') return { mode: 'common', note: '07 号 §7.3 —— 公共库不是业务模块,只跑 G-16' }
  if (svc === 'gateway') return { mode: 'gateway', note: '07 号 §5 第 7 条 + §7.2 —— 接入层特例,只跑 G-16 / G-17' }
  return { mode: 'full', note: null }
}
function buildModule(root, svc, stagedSet) {
  const srcRoot = path.join(root, 'services', svc, 'src', 'main', 'java')
  const pkgRoot = fs.existsSync(srcRoot) ? findPackageRoot(srcRoot, svc) : null
  const files = []
  if (pkgRoot) {
    for (const abs of walkJava(pkgRoot)) {
      const relPath = toPosix(path.relative(root, abs))
      if (stagedSet && !stagedSet.has(relPath)) continue
      const dirRel = toPosix(path.relative(pkgRoot, path.dirname(abs)))
      const segs = dirRel === '' ? [] : dirRel.split('/')
      files.push(parseJavaFile(abs, relPath, svc, segs.length > 0 ? segs[0] : '', dirRel))
    }
  }
  return { root, svc, pkgRoot, files, pomPath: path.join(root, 'services', svc, 'pom.xml') }
}
function checkModule(mod, mode) {
  const found = []
  const push = (v) => found.push(v)
  const full = mode === 'full'
  if (full && mod.pkgRoot) checkTopLevel(mod, push)
  if (full) checkG03(mod, push)
  if (full) checkImportBoundary(mod, push, 'G-04', ['controller'], ['repository', 'infrastructure'], 'controller/')
  if (full) checkImportBoundary(mod, push, 'G-05', ['application'], ['controller', 'infrastructure'], 'application/')
  if (full) checkImportBoundary(mod, push, 'G-06', ['domain'], ['controller', 'application', 'repository', 'infrastructure', 'pojo', 'config'], 'domain/')
  if (full) checkG07(mod, push)
  if (full) checkG08(mod, push)
  if (full) checkG09(mod, push)
  if (full) checkG10(mod, push)
  if (full) checkG11(mod, push)
  if (full) checkImportBoundary(mod, push, 'G-12', ['pojo'], ['application', 'controller', 'repository', 'infrastructure', 'config'], 'pojo/')
  if (full) checkG13(mod, push)
  if (full) checkG14(mod, push)
  if (full) checkG15(mod, push)
  checkG16(mod.root, mod.svc, mod.pomPath, push)
  if (full || mode === 'gateway') checkG17(mod, push)
  if (full) checkG18(mod, push)
  return found
}
function listServices(root) {
  const dir = path.join(root, 'services')
  if (!fs.existsSync(dir)) throw new UsageError('仓库内没有 services/ 目录:' + dir)
  return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()
}
/** 跑 git 并把 stdout 落到临时文件再读回(避免管道 stdio:受限环境不允许开命名管道),用完即删。 */
function gitLines(root, args) {
  const tmp = path.join(os.tmpdir(), 'layering-git-' + process.pid + '.out')
  const fd = fs.openSync(tmp, 'w')
  try {
    execFileSync('git', args, { cwd: root, stdio: ['ignore', fd, 'ignore'] })
  } finally {
    fs.closeSync(fd)
  }
  const text = fs.readFileSync(tmp, 'utf8')
  fs.rmSync(tmp, { force: true })
  return text.split('\n').map((s) => s.trim()).filter(Boolean)
}
function stagedFileList(root) {
  try {
    execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: root, stdio: 'ignore' })
  } catch {
    throw new UsageError('--staged 需要 git 仓库,但 ' + root + ' 不是 git 工作区')
  }
  return gitLines(root, ['diff', '--cached', '--name-only', '--diff-filter=ACMR'])
}
/** 暂存文件 → 相关服务集合 + 相关文件集合。 */
function stagedScope(files) {
  const staged = new Set()
  const services = new Set()
  for (const f of files) {
    const m = /^(services\/[^/]+)\/(?:src\/main\/java\/.*\.java|pom\.xml)$/.exec(f)
    if (!m) continue
    staged.add(f)
    services.add(m[1].split('/')[1])
  }
  return { staged, services }
}
function loadBaseline(root, baselinePath) {
  const abs = path.resolve(root, baselinePath)
  if (!fs.existsSync(abs)) {
    process.stderr.write('[baseline] 未找到豁免清单 ' + baselinePath + ',按空清单处理\n')
    return { entries: [] }
  }
  let data
  try {
    data = JSON.parse(readText(abs))
  } catch (e) {
    throw new UsageError('豁免清单不是合法 JSON:' + baselinePath + '(' + e.message + ')')
  }
  if (!data || data.version !== 1 || !Array.isArray(data.exempt)) throw new UsageError('豁免清单格式不合法(要求 version=1 且 exempt 为数组):' + baselinePath)
  data.exempt.forEach((e, idx) => {
    if (!e || typeof e.service !== 'string' || typeof e.rule !== 'string' || typeof e.path !== 'string') throw new UsageError('豁免清单第 ' + (idx + 1) + ' 条缺少 service/rule/path:' + baselinePath)
    if (!fs.existsSync(path.resolve(root, e.path))) process.stderr.write('[baseline] 第 ' + (idx + 1) + ' 条指向的文件已不存在:' + e.path + '\n')
  })
  return { entries: data.exempt }
}
function parseArgs(argv) {
  const opts = { service: null, all: false, staged: false, json: false, baseline: DEFAULT_BASELINE, root: process.cwd() }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--all') opts.all = true
    else if (a === '--staged') opts.staged = true
    else if (a === '--json') opts.json = true
    else if (a === '--service' || a === '--baseline' || a === '--root') {
      const v = argv[i + 1]
      if (!v || v.startsWith('--')) throw new UsageError(a + ' 需要一个参数值')
      i += 1
      if (a === '--service') opts.service = v
      else if (a === '--baseline') opts.baseline = v
      else opts.root = v
    } else throw new UsageError('未知选项:' + a)
  }
  if (opts.service && opts.all) throw new UsageError('--service 与 --all 不能同时使用')
  return opts
}
function main() {
  const opts = parseArgs(process.argv.slice(2))
  const root = path.resolve(opts.root)
  if (!fs.existsSync(root)) throw new UsageError('--root 指向的目录不存在:' + root)
  let services = []
  let stagedSet = null
  if (opts.service) {
    if (!listServices(root).includes(opts.service)) throw new UsageError('services/' + opts.service + ' 不存在')
    services = [opts.service]
  } else if (opts.staged) {
    const scope = stagedScope(stagedFileList(root))
    services = [...scope.services].sort()
    stagedSet = scope.staged
  } else {
    services = listServices(root)
  }
  const baseline = loadBaseline(root, opts.baseline)
  const violations = []
  const exempted = []
  const checkedServices = []
  let fileCount = 0
  for (const svc of services) {
    const plan = rulesForService(svc)
    const mod = buildModule(root, svc, stagedSet)
    const pomStaged = stagedSet ? stagedSet.has(toPosix(path.relative(root, mod.pomPath))) : false
    if (stagedSet && mod.files.length === 0 && !pomStaged) continue
    if (plan.note) process.stderr.write('[skip] services/' + svc + ':' + plan.note + '\n')
    if (mod.pkgRoot) fileCount += mod.files.length
    if (fs.existsSync(mod.pomPath)) fileCount += 1
    checkedServices.push(svc)
    violations.push(...checkModule(mod, plan.mode))
  }
  violations.sort((a, b) => {
    if (a.rule !== b.rule) return a.rule < b.rule ? -1 : 1
    if (a.path !== b.path) return a.path < b.path ? -1 : 1
    return a.line - b.line
  })
  const remaining = []
  const hitKeys = new Set()
  for (const v of violations) {
    const hit = baseline.entries.find((e) => e.service === v.service && e.rule === v.rule && e.path === v.path)
    if (!hit) remaining.push(v)
    else { hitKeys.add(v.service + ' ' + v.rule + ' ' + v.path); exempted.push({ ...v, reason: hit.reason || '', owner: hit.owner || '', expires: hit.expires || '' }) }
  }
  if (opts.json) {
    process.stdout.write(JSON.stringify({ services: checkedServices, files: fileCount, violations: remaining, exempted }, null, 2) + '\n')
  } else {
    for (const v of remaining) process.stdout.write(v.rule + ' ' + v.path + ':' + v.line + ' ' + v.message + '\n')
    for (const v of exempted) process.stderr.write('[exempt] ' + v.rule + ' ' + v.path + ':' + v.line + ' ' + v.message + '\n')
    process.stdout.write('LAYERING_CHECK services=' + checkedServices.length + ' files=' + fileCount + ' violations=' + remaining.length + ' exempted=' + exempted.length + ' baselineEntries=' + hitKeys.size + '\n')
  }
  process.exit(remaining.length > 0 ? 1 : 0)
}
try {
  main()
} catch (e) {
  if (e instanceof UsageError) {
    process.stderr.write('错误:' + e.message + '\n' + USAGE + '\n')
    process.exit(2)
  }
  throw e
}
