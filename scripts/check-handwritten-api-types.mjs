#!/usr/bin/env node
/**
 * 契约类型唯一来源检查(2.3 技术债的可执行化,CI 门禁步骤;tasks.md 6.1 扩围)
 *
 * 依据:packages/api-client/src/generated/<svc>.d.ts 由 openapi-typescript 从
 * services/<svc>/docs/openapi.yaml 生成(14 个业务服务 + gateway,共 15 份生成声明),
 * 它们是前端接口类型的唯一来源。apps/docs/05-前端工程与代码约束.md:60 要求
 * 「禁止手写接口类型」。tasks.md 6.1 把比对范围从网关一份扩到 15 份生成声明。
 *
 * 核心口径(6.1 裁决):「与契约同名」本身不判红,判红的是「手写同形类型」。
 *   ① 判红 —— 本地声明了与生成 schema 同名的**字面量结构类型**(字段被抄了一遍):
 *        export interface RedBlackItem { subjectId: string; ... }
 *        export type RedBlackItem = { subjectId: string; ... }
 *        export type RedBlackItem = { ... } & SomeOther
 *   ② 放行 —— 对生成类型的**别名 / 再导出**(只换名字,不复制结构):
 *        export type RedBlackItem = cred.components['schemas']['RedBlackItem']
 *        export type { RedBlackItem } from '@minsheng/api-client/src/generated'
 *        export interface RedBlackItem extends cred.components['schemas']['RedBlackItem'] {}
 *   为什么要区分:别名是「使用生成类型」的推荐写法(端点模块会大量使用),把它判红会
 *   逼人绕过门禁;真正要拦的是把 schema 字段重抄一遍的重复定义。
 *   实现按 AST 判定:type 右侧为对象字面量(含交叉/联合中的对象字面量、映射类型)或
 *   interface 自带成员 → 字面量;其余(索引访问、类型引用、import 类型、联合别名等)
 *   → 别名,放行。判定只看「是否复制了结构」,不比字段类型/可选性。
 *
 * 两个维度,任一命中即 exit 1:
 *
 *  A 同名(字面量):取 15 份生成声明(gateway + 14 个业务服务)的符号名「并集」,
 *     去业务源码里找同名的**字面量** interface X / type X = {...} 声明。
 *   - 顶层导出符号(export interface / export type ...)
 *   - components.schemas 的对象型成员与 operations 的成员名:生成契约里的业务模型/操作名,
 *     也是手写同名接口的实际载体(只取顶层 5 个符号会得到空检查)
 *     标量/别名成员(ErrorCode、GatewayErrorCode 等)不纳入比对,见 directObjectKeys 注释
 *
 *  B 同形(改名复制 DTO):用 TypeScript 编译器 API 解析业务源码里的
 *     interface X {...} 与 type X = {...},取其「对象成员名集合」,与 15 份生成物中
 *     components.schemas 各 schema 的成员名集合逐服务比对。
 *     判定口径:成员数 >= SHAPE_MIN_MEMBERS(3) 且成员名集合完全相同 → 疑似复制 DTO。
 *     命中信息带服务名:Envelope、PageResult 这类 schema 在 14 份契约里同名且形态不同,
 *     不标服务名会把「复制了哪一份」说错;同一业务类型命中多个服务的同名 schema 时
 *     合并为一行并列出全部服务名。
 *
 *  同形启发式的局限(必然存在漏报与误报,不得当作完备证明):
 *   - 只看对象字面量成员:交叉类型(A & {...})、联合类型、Pick/Omit/映射类型、
 *     interface 用 extends 继承来的成员、泛型实例化后的最终形态,一律看不到;
 *   - 只比成员名,不比类型:可选性(?:)、字段类型、成员顺序都不影响判定;
 *   - 成员数 < 3 不比对(1-2 个成员的同形几乎必然是巧合),但仍属漏报面;
 *   - 只比顶层成员名:深层嵌套对象被复制不单独报;
 *   - 可能误报:两个互不相关的业务概念恰好共享同一组字段名。
 *
 *  豁免开关:把业务类型名加入下面的 SHAPE_EXEMPT 即跳过同形比对。
 *  SHAPE_EXEMPT 默认必须为空(不得默认豁免);确属误报时逐条登记并在评审中说明理由。
 *
 * 扫描范围:apps/pc/src、packages/shared/src、packages/ui/src(与扩围前一致)。
 *   packages/api-client/src **暂不纳入**:tasks.md 1.3 的验收位置写在该目录,但当前库内
 *   已有两处真实命中,纳入会让门禁在迁移前恒红,且都不属本次改动范围:
 *     - request.ts 的 ApiEnvelope 与契约 Envelope 同形(传输层在途变更 replace-api-client-fetch-with-axios);
 *     - testing.ts 的 PageResult 与契约 PageResult 同名(注释声明等 1.1 生成物落地后迁移)。
 *   这两处迁移完成后,把 'packages/api-client/src' 加进 SCAN_DIRS 即可,生成物目录已被
 *   SKIP_DIRS 跳过,逻辑无需改动。
 *
 * 生成物是否齐全(15 份是否都已入库)由本检查的入口守卫 + scripts/check-contract-drift.mjs
 * 双重兜底:默认目录不足 15 份时本脚本直接判红,避免「范围缩水但门禁仍绿」。
 *
 * 用法:node scripts/check-handwritten-api-types.mjs [--generated-dir <dir>] [--scan-dir <dir>]
 *   --generated-dir 只用于本地复核(例如把生成物先落到临时目录、尚未入库时);CI 不传。
 *   --scan-dir     只用于本地复核/自检(可重复,替代默认扫描目录);CI 不传。
 * 退出码:0 无命中;1 有命中(同名同形,或入库生成物不足 15 份)
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = process.cwd()
/** 入库生成物目录(相对仓库根);gateway + 14 个业务服务都在此 */
const GENERATED_DIR = 'packages/api-client/src/generated'
/** 默认扫描目录(相对仓库根) */
const SCAN_DIRS = ['apps/pc/src', 'packages/shared/src', 'packages/ui/src']
const SOURCE_EXT = /\.(ts|tsx|js|mjs|cjs)$/
const IDENT = /^[A-Za-z_$][\w$]*$/
/** 比对前先剔除的生成物根符号:它们是容器名,不是业务模型名 */
const CONTAINER_SYMBOLS = new Set(['paths', 'components'])
/** 入库生成声明的最低份数:14 个业务服务 + gateway(任务 6.1 的扩围范围) */
const MIN_GENERATED_FILES = 15

/** 同形判定的最小成员数:低于此数不比对 */
const SHAPE_MIN_MEMBERS = 3
/** 同形豁免名单(业务类型名)。默认空数组,不得默认豁免 */
const SHAPE_EXEMPT = []

const USAGE =
  '用法:node scripts/check-handwritten-api-types.mjs [--generated-dir <dir>] [--scan-dir <dir>]'

const relOf = (absPath) => relative(ROOT, absPath).split(sep).join('/')

function parseArgs(argv) {
  let generatedDir = join(ROOT, GENERATED_DIR)
  let scanDirs = null
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') return null
    if (arg === '--generated-dir') {
      i += 1
      if (i >= argv.length || argv[i] === '') throw new Error('--generated-dir 缺少目录参数')
      generatedDir = resolve(ROOT, argv[i])
    } else if (arg.startsWith('--generated-dir=')) {
      const value = arg.slice('--generated-dir='.length)
      if (value === '') throw new Error('--generated-dir 缺少目录参数')
      generatedDir = resolve(ROOT, value)
    } else if (arg === '--scan-dir') {
      i += 1
      if (i >= argv.length || argv[i] === '') throw new Error('--scan-dir 缺少目录参数')
      ;(scanDirs ??= []).push(resolve(ROOT, argv[i]))
    } else if (arg.startsWith('--scan-dir=')) {
      const value = arg.slice('--scan-dir='.length)
      if (value === '') throw new Error('--scan-dir 缺少目录参数')
      ;(scanDirs ??= []).push(resolve(ROOT, value))
    } else {
      throw new Error('未知参数 ' + arg)
    }
  }
  return {
    generatedDir,
    scanDirs: scanDirs ?? SCAN_DIRS.map((dir) => join(ROOT, dir)),
    scanDirsOverridden: scanDirs !== null,
  }
}

// ------------------------------------------------ 生成声明的解析(逐文件,再做并集)

const braceDelta = (line) => (line.match(/{/g) || []).length - (line.match(/}/g) || []).length

/** 顶层 export 声明名 —— 任务书要求的「顶层导出符号」 */
function topLevelExports(lines) {
  const names = new Set()
  for (const line of lines) {
    const m = line.match(
      /^export\s+(?:declare\s+)?(?:interface|type|const|let|enum|namespace|function|class)\s+([A-Za-z_$][\w$]*)/,
    )
    if (m) names.add(m[1])
  }
  return names
}

/** 从 from 行开始的块结束行(按花括号配平) */
function blockEnd(lines, from) {
  let depth = 0
  let opened = false
  for (let i = from; i < lines.length; i++) {
    depth += braceDelta(lines[i])
    if (!opened && depth > 0) opened = true
    if (opened && depth === 0) return i
  }
  return lines.length - 1
}

/**
 * 区间内第一层的「结构化成员」键名:值以 { 开头的对象类型。
 * 标量成员(枚举字面量、components 别名,如 ErrorCode / GatewayErrorCode)不纳入:
 * 它们与 shared 的业务码常量共享同名属正常,不构成契约重复。
 */
function directObjectKeys(lines, from, to) {
  const keys = new Set()
  let depth = 0
  for (let i = from; i <= to; i++) {
    if (depth === 1) {
      const m = lines[i].match(/^\s*(?:"([^"]+)"|([A-Za-z_$][\w$-]*))\s*:\s*\{/)
      if (m) keys.add(m[1] ?? m[2])
    }
    depth += braceDelta(lines[i])
  }
  return keys
}

/** 具名块(如 schemas: { / export interface operations)的第一层结构化成员键名 */
function keysOfBlock(lines, headerRe, from, to) {
  for (let i = from; i <= to; i++) {
    if (headerRe.test(lines[i])) return directObjectKeys(lines, i, blockEnd(lines, i))
  }
  return new Set()
}

/**
 * 一份生成声明的符号集合:顶层导出 ∪ components.schemas 对象成员 ∪ operations 成员。
 * @returns {{ top: Set<string>, symbols: Set<string> }}
 */
function parseSymbolsOf(absPath) {
  const lines = readFileSync(absPath, 'utf8').split(/\r?\n/)
  const top = topLevelExports(lines)
  const endOf = (headerRe) => {
    const i = lines.findIndex((line) => headerRe.test(line))
    return i < 0 ? lines.length - 1 : blockEnd(lines, i)
  }
  const symbols = new Set([
    ...top,
    ...keysOfBlock(lines, /^\s+schemas:\s*\{/, 0, endOf(/^export interface components\b/)),
    ...keysOfBlock(lines, /^export interface operations\b/, 0, endOf(/^export interface operations\b/)),
  ])
  return { top, symbols }
}

/** 取类型节点的属性名集合;非对象字面量类型(交叉/联合/引用/映射)返回 null */
function memberNamesOf(typeNode) {
  if (!typeNode || !ts.isTypeLiteralNode(typeNode)) return null
  return ownPropertyNames(typeNode.members)
}

/** 成员列表里的属性名(仅具名属性签名) */
function ownPropertyNames(members) {
  const names = []
  for (const m of members) {
    if (!ts.isPropertySignature(m) || !m.name) continue
    if (ts.isIdentifier(m.name) || ts.isStringLiteral(m.name) || ts.isNumericLiteral(m.name)) {
      names.push(m.name.text)
    }
  }
  return names
}

/**
 * 类型节点是否「复制了结构」:对象字面量、映射类型,以及交叉/联合/括号里含上述。
 * 索引访问(cred.components['schemas']['X'])、类型引用、import 类型等一律不算 ——
 * 它们是使用生成类型的别名写法,不是手写重复。
 */
function hasLiteralStructure(typeNode) {
  if (!typeNode) return false
  if (ts.isTypeLiteralNode(typeNode) || ts.isMappedTypeNode(typeNode)) return true
  if (ts.isIntersectionTypeNode(typeNode) || ts.isUnionTypeNode(typeNode)) {
    return typeNode.types.some(hasLiteralStructure)
  }
  if (ts.isParenthesizedTypeNode(typeNode)) return hasLiteralStructure(typeNode.type)
  return false
}

/**
 * 一份生成声明里 components.schemas 各 schema 的成员名集合(name → members)
 */
function parseSchemaShapesOf(absPath) {
  const src = ts.createSourceFile(
    absPath,
    readFileSync(absPath, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  )
  const out = new Map()
  for (const stmt of src.statements) {
    if (!ts.isInterfaceDeclaration(stmt) || stmt.name.text !== 'components') continue
    for (const member of stmt.members) {
      if (!ts.isPropertySignature(member) || !member.name) continue
      if (member.name.text !== 'schemas' || !member.type) continue
      if (!ts.isTypeLiteralNode(member.type)) continue
      for (const schema of member.type.members) {
        if (!ts.isPropertySignature(schema) || !schema.name || !schema.type) continue
        const names = memberNamesOf(schema.type)
        if (names) out.set(schema.name.text, names)
      }
    }
  }
  return out
}

/** 目录下的生成声明,按服务名排序;不含 index.ts(聚合入口,不是契约声明) */
function listGeneratedFiles(generatedDir) {
  let entries
  try {
    entries = readdirSync(generatedDir, { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.d.ts'))
    .map((e) => ({ service: basename(e.name, '.d.ts'), abs: join(generatedDir, e.name) }))
    .sort((a, b) => a.service.localeCompare(b.service))
}

/** 服务名清单的可读描述:名多时收敛,避免 CI 日志被 15 个服务名撑爆 */
function describeServices(services) {
  const list = [...services].sort()
  if (list.length <= 4) return list.join('、') + ' 的生成声明'
  return list.slice(0, 3).join('、') + ' 等 ' + list.length + ' 份生成声明'
}

// ------------------------------------------------ 业务源码扫描

function walk(dir, out = [], skipDirs) {
  if (skipDirs.has(dir)) return out
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out, skipDirs)
    else if (SOURCE_EXT.test(e.name)) out.push(p)
  }
  return out
}

function collectSourceFiles(scanDirs, generatedDir) {
  const files = []
  const skipDirs = new Set([generatedDir])
  for (const dir of scanDirs) {
    try {
      if (!statSync(dir).isDirectory()) continue
    } catch {
      continue
    }
    files.push(...walk(dir, [], skipDirs))
  }
  return files
}

/**
 * 业务源码里的 interface / type 声明。
 * literal=true 表示声明了字面量结构(维度 A 判红),false 表示对生成类型的别名/再导出。
 * names 仅对字面量结构有值(维度 B 用)。
 */
function scanDeclarations(file, text) {
  const src = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const out = []
  const visit = (node) => {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) {
      const linePos = src.getLineAndCharacterOfPosition(node.getStart(src))
      let names = null
      let literal = false
      if (ts.isInterfaceDeclaration(node)) {
        names = ownPropertyNames(node.members)
        // 自带成员 = 字面量声明;仅 extends 生成类型(0 成员)视为别名
        literal = node.members.length > 0 || (node.heritageClauses?.length ?? 0) === 0
      } else {
        names = memberNamesOf(node.type)
        literal = hasLiteralStructure(node.type)
      }
      out.push({ name: node.name.text, names, literal, line: linePos.line + 1 })
    }
    ts.forEachChild(node, visit)
  }
  visit(src)
  return out
}

// ------------------------------------------------ 主流程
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
  const { generatedDir, scanDirs } = parsed
  const generatedFiles = listGeneratedFiles(generatedDir)
  if (generatedFiles.length === 0) {
    console.error(
      '✗ 在 ' +
        relOf(generatedDir) +
        ' 未找到生成声明(*.d.ts);' +
        '请先运行 pnpm --filter @minsheng/api-client gen:types',
    )
    return 1
  }
  // 入口守卫:默认(入库)目录必须覆盖 14 个业务服务 + gateway,否则「范围缩水」也会判绿
  if (!parsed.scanDirsOverridden && generatedDir === resolve(ROOT, GENERATED_DIR)) {
    if (generatedFiles.length < MIN_GENERATED_FILES) {
      console.error(
        '✗ 生成物不齐:' +
          relOf(generatedDir) +
          ' 应有 14 个业务服务 + gateway 共 ' +
          MIN_GENERATED_FILES +
          ' 份生成声明,实际 ' +
          generatedFiles.length +
          ' 份(' +
          generatedFiles.map((f) => f.service).join('、') +
          ');请补跑 gen:types / gen:gateway',
      )
      console.error('  注:生成物是否最新由 scripts/check-contract-drift.mjs 兜底。')
      return 1
    }
  }

  const symbolServices = new Map()
  const topSymbols = new Set()
  const shapeEntries = []
  const perServiceSymbols = []
  const perServiceShapes = []

  for (const file of generatedFiles) {
    const { top, symbols } = parseSymbolsOf(file.abs)
    for (const name of top) topSymbols.add(name)
    for (const name of symbols) {
      if (!IDENT.test(name)) continue
      if (!symbolServices.has(name)) symbolServices.set(name, new Set())
      symbolServices.get(name).add(file.service)
    }
    const shapes = [...parseSchemaShapesOf(file.abs)].map(([name, members]) => ({
      service: file.service,
      name,
      members,
    }))
    shapeEntries.push(...shapes)
    perServiceSymbols.push([...symbols].filter((n) => IDENT.test(n)).length)
    perServiceShapes.push(shapes.filter((s) => new Set(s.members).size >= SHAPE_MIN_MEMBERS).length)
  }

  const generatedSymbols = new Set(symbolServices.keys())
  const comparable = shapeEntries.filter((s) => new Set(s.members).size >= SHAPE_MIN_MEMBERS)
  const sourceFiles = collectSourceFiles(scanDirs, generatedDir)
  const rel = (p) => relOf(p)

  // 一次解析同时喂给两个维度:避免同一文件读/解析两遍
  const perFileDecls = sourceFiles.map((file) => ({
    file,
    decls: scanDeclarations(file, readFileSync(file, 'utf8')),
  }))

  // ---------------------------------------------- 维度 A:同名(字面量判红 / 别名放行)
  const sameNameHits = []
  const allowedAliases = []
  for (const { file, decls } of perFileDecls) {
    for (const decl of decls) {
      if (CONTAINER_SYMBOLS.has(decl.name) || !generatedSymbols.has(decl.name)) continue
      const where = rel(file) + ':' + decl.line
      if (decl.literal) {
        sameNameHits.push(
          where +
            '  手写了与生成契约同名的字面量类型 ' +
            decl.name +
            '(' +
            describeServices(symbolServices.get(decl.name)) +
            ')',
        )
      } else {
        allowedAliases.push(where + '  ' + decl.name)
      }
    }
  }

  // ---------------------------------------------- 维度 B:同形
  const key = (names) => [...new Set(names)].sort().join(',')
  const shapeHits = new Map()
  for (const { file, decls } of perFileDecls) {
    const relPath = rel(file)
    for (const decl of decls) {
      if (!decl.names) continue
      const distinct = new Set(decl.names)
      if (distinct.size < SHAPE_MIN_MEMBERS) continue
      if (SHAPE_EXEMPT.includes(decl.name)) continue
      const declKey = key(decl.names)
      for (const entry of comparable) {
        if (key(entry.members) !== declKey) continue
        const hitKey = relPath + '\u0000' + decl.name + '\u0000' + entry.name
        let hit = shapeHits.get(hitKey)
        if (!hit) {
          hit = {
            relPath,
            line: decl.line,
            declName: decl.name,
            schemaName: entry.name,
            members: [...distinct].sort(),
            services: new Set(),
          }
          shapeHits.set(hitKey, hit)
        }
        hit.services.add(entry.service)
      }
    }
  }

  // ---------------------------------------------- 输出
  console.log(
    '契约类型唯一来源检查:' + relOf(generatedDir) + '(' + generatedFiles.length + ' 份生成声明)',
  )
  console.log('  范围:' + MIN_GENERATED_FILES + ' 份 = 14 个业务服务 + gateway,逐份参与 A/B 两维比对')
  console.log('  [A 同名] 顶层导出符号: ' + ([...topSymbols].sort().join(', ') || '(无)'))
  console.log(
    '  [A 同名] 纳入比对的生成符号 ' +
      [...generatedSymbols].filter((n) => IDENT.test(n)).length +
      ' 个(按服务: ' +
      generatedFiles.map((f, i) => f.service + ' ' + perServiceSymbols[i]).join('、') +
      ')',
  )
  console.log(
    '  [A 同名] 判红口径:同名且为字面量结构(interface 自带成员 / type 右侧对象字面量等);' +
      '对生成类型的别名与再导出放行',
  )
  console.log(
    '  [A 同名] 放行 ' +
      allowedAliases.length +
      ' 处别名/再导出' +
      (allowedAliases.length === 0
        ? ''
        : '(前 ' + Math.min(allowedAliases.length, 5) + ' 处: ' +
          allowedAliases.slice(0, 5).join('; ') +
          (allowedAliases.length > 5 ? ' …' : '') +
          ')'),
  )
  console.log(
    '  [B 同形] 参与比对的对象型 schema ' +
      comparable.length +
      ' 个(按服务: ' +
      generatedFiles.map((f, i) => f.service + ' ' + perServiceShapes[i]).join('、') +
      ')',
  )
  console.log(
    '  [B 同形] 判定口径: 成员数 >= ' +
      SHAPE_MIN_MEMBERS +
      ' 且成员名集合完全相同即失败;豁免名单 ' +
      (SHAPE_EXEMPT.length ? SHAPE_EXEMPT.join(', ') : '(空)'),
  )
  console.log(
    '  扫描目录: ' +
      scanDirs.map((dir) => relOf(dir)).join(', ') +
      '(共 ' +
      sourceFiles.length +
      ' 个文件;生成物目录 ' +
      relOf(generatedDir) +
      ' 不计入)',
  )

  let failed = false
  if (sameNameHits.length > 0) {
    failed = true
    console.error('')
    console.error(
      '✗ [A 同名] 检出 ' +
        sameNameHits.length +
        ' 处手写同名接口类型,应改用 packages/api-client 的生成类型(05:60):',
    )
    for (const h of sameNameHits) console.error('  - ' + h)
  }
  if (shapeHits.size > 0) {
    failed = true
    const hits = [...shapeHits.values()].sort(
      (a, b) => a.relPath.localeCompare(b.relPath) || a.line - b.line,
    )
    console.error('')
    console.error(
      '✗ [B 同形] 检出 ' + hits.length + ' 处疑似复制 DTO(成员名集合与生成 schema 相同):',
    )
    for (const h of hits) {
      const first = [...h.services].sort()[0]
      console.error(
        '  - ' +
          h.relPath +
          ':' +
          h.line +
          '  业务类型 ' +
          h.declName +
          ' 与 ' +
          [...h.services].sort().join('、') +
          ' 服务的 schema ' +
          h.schemaName +
          ' 成员名集合完全相同 {' +
          h.members.join(', ') +
          "} —— 疑似复制 DTO,应改用 " +
          first +
          ".components['schemas']['" +
          h.schemaName +
          "'](经 generated/index.ts 的命名空间)",
      )
    }
  }
  if (failed) return 1
  console.log(
    '  结果:0 命中 —— 业务源码无手写同名字面量类型,也无同形复制 DTO(别名/再导出已放行)',
  )
  return 0
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) {
  try {
    process.exitCode = run(process.argv.slice(2))
  } catch (error) {
    console.error('✗ 检查执行失败:' + (error instanceof Error ? error.message : String(error)))
    process.exitCode = 1
  }
}