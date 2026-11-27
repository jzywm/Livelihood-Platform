/**
 * 门禁单测：路由生成文件里不得出现字面量路径，且路径表达式的标识符必须来自注册表或 `paths` 常量
 * （tasks 2.4 / 2.5；spec「字面量门禁覆盖全部路由源」、design.md D3）。
 *
 * 为什么需要它：注册表是单一事实源（D2/D4），但页面铺开后有人图省事在路由文件里再手写一条字面量
 * 路由，`/manage/*` 一类深链就会与注册表漂移，助手白名单（D4）也会漏页。本门禁把「路径只能来自
 * 注册表」这句 MUST 落成可执行断言。
 *
 * 两条口径：
 * - **写法（tasks 2.4）**：用 TypeScript AST 遍历 JSX 属性，`path` / `to` 的初始化器是字符串字面量、
 *   无插值模板串、或由字面量组成的拼接（`+`）即失败。正则做不到这点：`{'/x' + ''}` 与 `` {`/x`} ``
 *   都能从旧的四种引号正则下溜走（design.md D3）。
 * - **来源（tasks 2.5）**：非字面量表达式（`Identifier` / `PropertyAccess` / `CallExpression`）继续
 *   校验标识符来源——来自 `./registry`（`ROUTE_REGISTRY` / `INFRA_ROUTES`）或 `./paths` 的导入放行；
 *   来自其他模块的导入、以及「本地常量且其值就是字面量」的标识符判红；函数参数与局部函数名
 *   （`segment`、`infraPath`、`relativeSegment`）不是跨模块常量，放行。
 *
 * 扫描范围（design.md D3）：`apps/pc/src/routes` 下（含子目录）渲染 `<Route>` 或 `<Navigate>` 且非
 * `*.test.tsx` 的 `.tsx` 文件——不是只扫 `router.tsx`，将来新增的路由文件自动纳入。
 *
 * 「临时手写一条字面量路由应使本测试变红」用 fixture 反向用例等价证明；真实文件另有一条「注入一条
 * 手写路由必红」的用例，保证门禁不是空转（扫到空集合时不会假装通过）。
 */
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import routerSource from './router.tsx?raw'

/** 失败提示的固定文案（任务书要求出现「路径必须来自 registry」） */
const GATE_HINT = '路径必须来自 registry'

/** 渲染路由的 JSX 元素名：只扫这两类，`<Link to>` 一类不在门禁范围内 */
const ROUTE_ELEMENTS: ReadonlySet<string> = new Set(['Route', 'Navigate'])

/** 承载路径的属性名 */
const ROUTE_ATTRIBUTES: ReadonlySet<string> = new Set(['path', 'to'])

/** 唯一放行的导入来源：注册表与 `paths` 常量（design.md D2/D3、tasks 2.5） */
const ALLOWED_IMPORT_SOURCES: ReadonlySet<string> = new Set(['./registry', './paths'])

/** 全站兜底段：按定义不是业务路径，豁免（spec「唯一路径清单」） */
const CATCH_ALL_PATH = '*'

/** 仓库根下的路由源目录（相对仓库根） */
const ROUTES_DIR_SEGMENTS = 'apps/pc/src/routes'

/** 路由源文件目录的展示名（失败消息给出仓库相对路径） */
const ROUTES_DIR_LABEL = ROUTES_DIR_SEGMENTS

/** 抹掉 Windows 盘符前多出来的那个斜杠（POSIX 下没有前导斜杠，正则不匹配） */
function withoutDrivePrefix(path: string): string {
  return path.replace(/^\/(?=[A-Za-z]:)/, '')
}

/** 进程 cwd（vitest 以仓库根启动）；jsdom 下 `process` 仍是 Node 的，但不做静态类型依赖 */
function workingDirectory(): string | null {
  const globalProcess = (globalThis as unknown as { process?: { cwd?: () => string } }).process
  return globalProcess?.cwd?.() ?? null
}

/**
 * `apps/pc/src/routes` 的候选绝对路径（按优先级）。
 *
 * 不能只认一种推导：vitest 里 `import.meta.url` 既可能是 `file:///D:/progrom/apps/...`（带盘符），
 * 也可能是 `/apps/pc/...` 这类去掉盘符的形式——后者在 Windows 上会被解析成**当前盘根**下的
 * `\apps\pc\src\routes`，扫描目录整个跑偏（门禁扫错地方比不扫更危险）。故给两个候选：
 * 1. 本文件就在 `apps/pc/src/routes` 下，文件 URL 上溯四级即仓库根（首选，不依赖启动目录）；
 * 2. 进程 cwd 下拼同一相对路径（vitest 以仓库根启动时的兜底）。
 *
 * 只取 `pathname` 而不把 `URL` 对象直接喂给 `fs`：jsdom 的 `URL` 与 Node 的 `URL` 不是同一个类。
 */
function routeDirCandidates(): string[] {
  const candidates: string[] = []
  const repoRoot = withoutDrivePrefix(
    decodeURIComponent(new URL('../../../../', import.meta.url).pathname),
  )
  candidates.push(joinPath(repoRoot, ROUTES_DIR_SEGMENTS))
  const cwd = workingDirectory()
  if (cwd !== null) candidates.push(joinPath(cwd, ROUTES_DIR_SEGMENTS))
  return candidates
}

/**
 * 定位路由源目录：候选必须**真能列出 `router.tsx`** 才算命中，都命中不了就抛错。
 *
 * 「扫不到就返回空集合」会让门禁假装通过——那正是本门禁要消除的失效模式。
 */
function resolveRoutesDir(fs: NodeFsModule): string {
  const candidates = routeDirCandidates()
  for (const candidate of candidates) {
    if (fs.existsSync(joinPath(candidate, 'router.tsx'))) return candidate
  }
  throw new Error(
    `定位 ${ROUTES_DIR_SEGMENTS} 失败：候选路径都不含 router.tsx（${candidates.join('、')}）。` +
      '门禁拒绝在扫描集合为空时假装通过。',
  )
}

/** 一条门禁违规：定位（文件 + 属性）、写法、取值与可直接展示的失败消息 */
export interface GateViolation {
  /** 仓库相对路径 */
  readonly file: string
  /** `path` 或 `to` */
  readonly attribute: string
  /** 违规形态：字面量 / 模板串 / 拼接（写法）、来源（tasks 2.5） */
  readonly form: '字面量' | '模板串' | '拼接' | '来源'
  /** 字面量取值；来源违规时是违规的标识符名 */
  readonly value: string
  /** 失败消息，恒含 {@link GATE_HINT} */
  readonly message: string
}

/** 一个待扫描的路由源文件 */
export interface RouteSourceFile {
  /** 仓库相对路径，例如 `apps/pc/src/routes/router.tsx` */
  readonly path: string
  readonly source: string
}

/** `fs.readdirSync(..., { withFileTypes: true })` 用到的目录项形状 */
interface FsDirent {
  readonly name: string
  isDirectory(): boolean
}

/** `node:fs` 在本门禁里用到的最小接口 */
interface NodeFsModule {
  readdirSync(dir: string, options: { readonly withFileTypes: true }): readonly FsDirent[]
  readFileSync(file: string, encoding: 'utf8'): string
  existsSync(path: string): boolean
}

/**
 * `node:fs` 的模块名放在变量里再用动态 import 取：`apps/pc` 的 tsconfig 只带 DOM 类型（没有
 * `@types/node`），静态 `import 'node:fs'` 会让 `pnpm typecheck` 报 TS2307。门禁不为此给仓库加一条
 * 依赖，运行时拿到的就是 Node 的 fs（类型由上面的最小接口描述）。
 */
const NODE_FS_MODULE: string = 'node:fs'

/** 取 `node:fs`（变量形式的动态 import：绕过静态类型解析，见 {@link NODE_FS_MODULE}） */
async function nodeFs(): Promise<NodeFsModule> {
  return (await import(/* @vite-ignore */ NODE_FS_MODULE)) as NodeFsModule
}

/** 拼接目录项（统一用 `/`，Windows 也认） */
function joinPath(dir: string, name: string): string {
  return dir.endsWith('/') ? `${dir}${name}` : `${dir}/${name}`
}

/**
 * 收集待扫描的路由源文件（tasks 2.4 的扫描范围）。
 *
 * 递归遍历目录，只收 `.tsx` 且渲染 `<Route>` / `<Navigate>` 的文件，排除 `*.test.tsx`（门禁自身的
 * fixture 就是源码串，不能被自己扫到）。`baseDir` 可注入，测试用它指到固定的真实目录；不传时按
 * {@link resolveRoutesDir} 的多候选定位，避免在错误目录上「扫到空集合却通过」。
 */
export async function collectRouteSources(baseDir?: string): Promise<RouteSourceFile[]> {
  const fs = await nodeFs()
  const root = baseDir ?? resolveRoutesDir(fs)
  const files: RouteSourceFile[] = []

  const walk = (dir: string, prefix: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const childDir = joinPath(dir, entry.name)
      if (entry.isDirectory()) {
        walk(childDir, `${prefix}${entry.name}/`)
        continue
      }
      // 排除测试文件（含将来可能加的 *.spec.tsx）；只收渲染路由元素的源文件
      if (!entry.name.endsWith('.tsx') || entry.name.endsWith('.test.tsx')) continue
      if (entry.name.endsWith('.spec.tsx')) continue
      const source = fs.readFileSync(childDir, 'utf8')
      if (!source.includes('<Route') && !source.includes('<Navigate')) continue
      files.push({ path: `${ROUTES_DIR_LABEL}/${prefix}${entry.name}`, source })
    }
  }

  walk(root, '')
  return files
}

/**
 * 一个标识符的绑定：来自哪个模块的导入，或本文件内的 `const` 及其初始化器。
 *
 * 取名 `IdentifierBinding` 而非 `Binding`：`Binding` 是 ACC 契约里的钱包绑定 schema 名，
 * 手写同名但语义无关的字面量类型会命中「同名同形」门禁（`scripts/check-handwritten-api-types.mjs` 维度 A）。
 */
type IdentifierBinding =
  | { readonly kind: 'import'; readonly from: string }
  | { readonly kind: 'const'; readonly initializer: ts.Expression }

/** 字面量路径的求值结果：写法 + 取值 */
interface LiteralPath {
  readonly form: '字面量' | '模板串' | '拼接'
  readonly value: string
}

/** 变量声明是否属于 `const`（只有 `const` 才是「常量」，`let`/`var` 可能是函数副作用） */
function isConstDeclaration(node: ts.VariableDeclaration): boolean {
  const list: ts.Node = node.parent
  return ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.Const) !== 0
}

/**
 * 收集本文件的标识符绑定：`import` 来源 + 各处 `const` 的初始化器。
 *
 * 同名以先出现者为准（再声明同名是源码错误，门禁不替 TS 猜）；函数声明、参数都不入表，因此它们
 * 在来源校验里落到「解析不到 → 放行」。
 */
function collectBindings(sourceFile: ts.SourceFile): Map<string, IdentifierBinding> {
  const bindings = new Map<string, IdentifierBinding>()

  const remember = (name: string, binding: IdentifierBinding): void => {
    if (!bindings.has(name)) bindings.set(name, binding)
  }

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const from = node.moduleSpecifier.text
      const clause = node.importClause
      if (clause !== undefined) {
        if (clause.name !== undefined) remember(clause.name.text, { kind: 'import', from })
        const named = clause.namedBindings
        if (named !== undefined) {
          if (ts.isNamespaceImport(named)) {
            remember(named.name.text, { kind: 'import', from })
          } else {
            for (const element of named.elements) {
              remember(element.name.text, { kind: 'import', from })
            }
          }
        }
      }
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      isConstDeclaration(node)
    ) {
      remember(node.name.text, { kind: 'const', initializer: node.initializer })
    }
    node.forEachChild(visit)
  }

  visit(sourceFile)
  return bindings
}

/**
 * 把「纯字面量」表达式求值；只要有一个片段不是字面量就返回 `null`（交给来源校验）。
 *
 * 覆盖任务书要求的三种写法：字符串字面量、无插值模板串、由字面量组成的 `+` 拼接。
 */
function literalValue(node: ts.Expression): LiteralPath | null {
  if (ts.isStringLiteral(node)) return { form: '字面量', value: node.text }
  if (ts.isNoSubstitutionTemplateLiteral(node)) return { form: '模板串', value: node.text }
  if (ts.isParenthesizedExpression(node)) return literalValue(node.expression)
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = literalValue(node.left)
    const right = literalValue(node.right)
    if (left === null || right === null) return null
    return { form: '拼接', value: left.value + right.value }
  }
  return null
}

/** 收集表达式里被读取的标识符（属性名、对象键、JSX 属性名都不算被读取的标识符） */
function collectIdentifiers(node: ts.Node): ts.Identifier[] {
  const found: ts.Identifier[] = []

  const walk = (current: ts.Node): void => {
    if (ts.isIdentifier(current)) {
      found.push(current)
      return
    }
    if (ts.isPropertyAccessExpression(current)) {
      walk(current.expression)
      return
    }
    if (ts.isPropertyAssignment(current)) {
      walk(current.initializer)
      return
    }
    if (ts.isJsxAttribute(current)) return
    current.forEachChild(walk)
  }

  walk(node)
  return found
}

/** 一个来源违规：违规标识符 + 为什么违规 */
interface SourceViolation {
  readonly identifier: string
  readonly why: string
}

/**
 * 来源校验（tasks 2.5）：递归解析表达式里的每个标识符。
 *
 * - 导入绑定：只有 `./registry` / `./paths` 放行，其他模块判红；
 * - 本地 `const`：解析其初始化器——初始化器本身是字面量则判红，否则继续递归（仍来自注册表就放行）；
 * - 其他（函数参数、局部函数名、未解析符号）不是跨模块常量，放行。
 */
function findSourceViolations(
  expression: ts.Expression,
  bindings: ReadonlyMap<string, IdentifierBinding>,
  visiting: readonly string[] = [],
): SourceViolation[] {
  const violations: SourceViolation[] = []

  for (const identifier of collectIdentifiers(expression)) {
    const name = identifier.text
    const binding = bindings.get(name)
    if (binding === undefined) continue

    if (binding.kind === 'import') {
      if (!ALLOWED_IMPORT_SOURCES.has(binding.from)) {
        violations.push({ identifier: name, why: `来自导入 '${binding.from}'，不是 ./registry 或 ./paths` })
      }
      continue
    }

    // 自引用/循环：不猜，放行（真有问题会由注册表侧的类型检查暴露）
    if (visiting.includes(name)) continue

    const literal = literalValue(binding.initializer)
    if (literal !== null) {
      if (literal.value === CATCH_ALL_PATH) continue
      violations.push({ identifier: name, why: `本地常量的值就是字面量路径 '${literal.value}'` })
      continue
    }

    violations.push(...findSourceViolations(binding.initializer, bindings, [...visiting, name]))
  }

  return violations
}

/** `path` / `to` 的初始化器转成表达式；`<Route path={<Foo />}>` 这类非路径写法返回 `null`（跳过） */
function pathExpression(initializer: ts.JsxAttributeValue): ts.Expression | null {
  if (ts.isStringLiteral(initializer)) return initializer
  if (ts.isJsxExpression(initializer)) return initializer.expression ?? null
  return null
}

/** JSX 元素名（`Route` / `Navigate`）；命名空间或成员写法按源码文本比较，不进白名单 */
function elementName(tagName: ts.JsxTagNameExpression, sourceFile: ts.SourceFile): string {
  return ts.isIdentifier(tagName) ? tagName.text : tagName.getText(sourceFile)
}

/** 校验一个 JSX 元素上的 `path` / `to` 属性 */
function attributeViolations(
  file: string,
  element: string,
  attribute: string,
  initializer: ts.JsxAttributeValue,
  bindings: ReadonlyMap<string, IdentifierBinding>,
): GateViolation[] {
  const expression = pathExpression(initializer)
  if (expression === null) return []

  const literal = literalValue(expression)
  if (literal !== null) {
    // 兜底段不是业务路径，豁免（spec「唯一路径清单」；任务书要求 `path="*"` 不判红）
    if (literal.value === CATCH_ALL_PATH) return []
    return [
      {
        file,
        attribute,
        form: literal.form,
        value: literal.value,
        message:
          `${GATE_HINT}：${file} 的 <${element} ${attribute}> 出现了${literal.form}路径 '${literal.value}'。` +
          '请在 routes/registry.ts 登记（INFRA_ROUTES）或从 ROUTE_REGISTRY / INFRA_ROUTES / paths 常量取用；' +
          '模板串与字面量拼接同样不允许（design.md D3）。',
      },
    ]
  }

  const violations = new Map<string, GateViolation>()
  for (const source of findSourceViolations(expression, bindings)) {
    const key = `${source.identifier}:${source.why}`
    if (violations.has(key)) continue
    violations.set(key, {
      file,
      attribute,
      form: '来源',
      value: source.identifier,
      message:
        `${GATE_HINT}：${file} 的 <${element} ${attribute}> 取了标识符 '${source.identifier}'（${source.why}）。` +
        '路径表达式的标识符必须来自 routes/registry.ts 的 ROUTE_REGISTRY / INFRA_ROUTES 或 routes/paths.ts（tasks 2.5）。',
    })
  }
  return [...violations.values()]
}

/**
 * 扫描一段路由源码，返回全部违规（tasks 2.4 / 2.5）。
 *
 * 按 TSX 解析（`ScriptKind.TSX`），递归遍历所有渲染 `<Route>` / `<Navigate>` 的 JSX 元素——包括
 * 写在外层路由 `element={<Navigate .../>}` 里的重定向，避免漏检。
 */
export function scanRouteSource(file: string, source: string): GateViolation[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const bindings = collectBindings(sourceFile)
  const violations: GateViolation[] = []

  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const element = elementName(node.tagName, sourceFile)
      if (ROUTE_ELEMENTS.has(element)) {
        for (const attribute of node.attributes.properties) {
          if (!ts.isJsxAttribute(attribute) || !ts.isIdentifier(attribute.name)) continue
          const name = attribute.name.text
          if (!ROUTE_ATTRIBUTES.has(name) || attribute.initializer === undefined) continue
          violations.push(...attributeViolations(file, element, name, attribute.initializer, bindings))
        }
      }
    }
    node.forEachChild(visit)
  }

  visit(sourceFile)
  return violations
}

/** fixture 断言用的紧凑报告：`属性=取值(写法)` */
function report(violations: readonly GateViolation[]): string[] {
  return violations.map((violation) => `${violation.attribute}=${violation.value}(${violation.form})`)
}

/** 三条「必红」的写法 fixture：字符串字面量、无插值模板串、字面量拼接 */
const LITERAL_FIXTURE = [
  '<Routes>',
  '  <Route path="/handwritten" element={<HandwrittenPage />} />',
  "  <Route path={'/single'} element={<Single />} />",
  '  <Route path={"/double"} element={<Double />} />',
  '  <Route path={`/template`} element={<Template />} />',
  "  <Route path={'/a' + '/b'} element={<Concat />} />",
  '  <Navigate to="/redirected" replace />',
  '</Routes>',
].join('\n')

/** 「放行」fixture：注册表 / paths 导入、注册表条目表达式、函数参数、局部函数、兜底段 */
const ALLOWED_FIXTURE = [
  "import { INFRA_ROUTES, ROUTE_REGISTRY } from './registry'",
  "import { CONSUMER_HOME_PATH, LOGIN_PATH, WORKSPACE_PATH } from './paths'",
  '',
  'function segment(path: string): string {',
  '  return path.replace(/^\\//, "")',
  '}',
  '',
  'function relativeSegment(prefix: string, path: string): string {',
  '  return segment(path.slice(prefix.length))',
  '}',
  '',
  'function infraPath(kind: string): string {',
  '  return kind',
  '}',
  '',
  'const HOME_PATH = ROUTE_REGISTRY[0].path',
  'const WORKSPACE_SEGMENT = segment(WORKSPACE_PATH)',
  '',
  'function tree(entry: { readonly path: string }, scope: string) {',
  '  return (',
  '    <Routes>',
  '      <Route path={segment(entry.path)} element={<EntryPage />} />',
  '      <Route path={segment(infraPath("alias"))} element={<Alias />} />',
  '      <Route path={relativeSegment(scope, entry.path)} element={<Deep />} />',
  '      <Route path={entry.path} element={<Raw />} />',
  '      <Route path={INFRA_ROUTES[0].path} element={<First />} />',
  '      <Route path={HOME_PATH} element={<Home />} />',
  '      <Route path={WORKSPACE_SEGMENT} element={<Workspace />} />',
  '      <Route path={CONSUMER_HOME_PATH} element={<Root />} />',
  '      <Route index element={<Navigate to={LOGIN_PATH} replace />} />',
  '      <Route path="*" element={<NotFoundPage />} />',
  '    </Routes>',
  '  )',
  '}',
].join('\n')

/**
 * 「必红」的来源 fixture：
 * - `ROGUE_CONST` 来自 `./rogue`（跨模块常量，tasks 2.5 点名要红的写法）；
 * - `ROUTE_SCOPE.MANAGE` 来自公共包 `@minsheng/shared`（公共工具层不得持有路由清单，spec D1）；
 * - `LOCAL_LITERAL` 是本文件的 `const`，但初值就是字面量（等价于手写路径）。
 */
const ROGUE_FIXTURE = [
  "import { ROGUE_CONST } from './rogue'",
  "import { ROUTE_SCOPE } from '@minsheng/shared'",
  "const LOCAL_LITERAL = '/local'",
  '',
  'export function gate() {',
  '  return (',
  '    <Routes>',
  '      <Route path={ROGUE_CONST} element={<Rogue />} />',
  '      <Route path={ROUTE_SCOPE.MANAGE} element={<Scoped />} />',
  '      <Route path={LOCAL_LITERAL} element={<Local />} />',
  '    </Routes>',
  '  )',
  '}',
].join('\n')

describe('AST 字面量门禁：写法（tasks 2.4）', () => {
  it('字符串字面量、无插值模板串、字面量拼接一律检出（换写法不能绕过）', () => {
    const violations = scanRouteSource('fixture.tsx', LITERAL_FIXTURE)

    expect(report(violations)).toEqual([
      'path=/handwritten(字面量)',
      'path=/single(字面量)',
      'path=/double(字面量)',
      'path=/template(模板串)',
      'path=/a/b(拼接)',
      'to=/redirected(字面量)',
    ])
    // 每条失败消息都要能被使用者直接读懂（任务书要求出现固定文案）
    expect(violations.every((violation) => violation.message.includes(GATE_HINT))).toBe(true)
  })

  it('兜底段 path="*" 是唯一豁免；其他字面量（含空串）仍判红', () => {
    const fixture = [
      '<Routes>',
      '  <Route path="*" element={<NotFoundPage />} />',
      "  <Route path={''} element={<Empty />} />",
      '</Routes>',
    ].join('\n')

    expect(report(scanRouteSource('fixture.tsx', fixture))).toEqual(['path=(字面量)'])
  })
})

describe('AST 字面量门禁：来源（tasks 2.5）', () => {
  it('注册表 / paths 的导入、注册表条目表达式、函数参数与局部函数放行（不误报）', () => {
    const violations = scanRouteSource('fixture.tsx', ALLOWED_FIXTURE)

    expect(report(violations)).toEqual([])
  })

  it('其他模块的导入与值为字面量的本地常量必红，并提示路径必须来自 registry', () => {
    const violations = scanRouteSource('fixture.tsx', ROGUE_FIXTURE)

    expect(report(violations)).toEqual([
      'path=ROGUE_CONST(来源)',
      'path=ROUTE_SCOPE(来源)',
      'path=LOCAL_LITERAL(来源)',
    ])
    expect(violations.every((violation) => violation.message.includes(GATE_HINT))).toBe(true)
    // 失败消息要点出越界来源，便于直接定位
    expect(violations[0]?.message).toContain('./rogue')
    expect(violations[1]?.message).toContain('@minsheng/shared')
    expect(violations[2]?.message).toContain('/local')
  })
})

describe('AST 字面量门禁：真实路由源文件（tasks 2.4 / 2.5）', () => {
  it('扫描范围覆盖 routes 下全部渲染 <Route>/<Navigate> 的 .tsx，且排除 *.test.tsx', async () => {
    const paths = (await collectRouteSources()).map((file) => file.path)

    // 不只扫 router.tsx：扫描集合由目录扫描得出（未来新增路由文件自动纳入）
    expect(paths).toContain('apps/pc/src/routes/router.tsx')
    expect(paths.every((path) => !path.endsWith('.test.tsx'))).toBe(true)
  })

  it('真实路由文件不含字面量路径、也没有越界来源：路径只能来自注册表', async () => {
    const files = await collectRouteSources()
    const violations = files.flatMap((file) => scanRouteSource(file.path, file.source))
    const detail = violations.map((violation) => violation.message).join('；')

    expect(report(violations), `${GATE_HINT}：${detail}`).toEqual([])
  })

  it('给真实路由文件注入一条手写路由时必红（门禁不是空转）', async () => {
    const files = await collectRouteSources()
    const router = files.find((file) => file.path === 'apps/pc/src/routes/router.tsx')
    expect(router !== undefined).toBe(true)

    const tampered = `${router?.source ?? ''}\n<Route path="/injected" element={<NotFoundPage />} />`

    expect(report(scanRouteSource('apps/pc/src/routes/router.tsx', tampered))).toEqual([
      'path=/injected(字面量)',
    ])
  })

  it('router.tsx 经 pageId → 组件的唯一映射取页面，且不内联角色域占位（tasks 3.2、D8）', () => {
    // 页面组件一律经 pages.ts 按 pageId 取用；取不到回落到唯一占位 PagePlaceholder
    expect(routerSource).toContain('getPageComponent(')
    expect(routerSource).toContain('PagePlaceholder')
    // 被注册表驱动的路由取代的两处角色域占位不得残留（唯一占位是 pages/PagePlaceholder）
    expect(routerSource).not.toContain('ScopeLandingPage')
    expect(routerSource).not.toContain('ScopeSubPage')
  })

  it('四个布局仍按路由级 lazy 各自分包（tasks 3.2 验证：构建产物为四个布局 chunk）', () => {
    for (const layout of ['ManageLayout', 'SuperviseLayout', 'OpsLayout', 'RiderLayout']) {
      expect(routerSource, `${layout} 不再经 React.lazy 独立分包`).toContain(
        `lazy(() => import('../layouts/${layout}'))`,
      )
    }
  })
})