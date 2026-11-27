/**
 * 监管工作台四卡口径用例(openspec 变更 add-supervise-workbench-page · 任务 1.2)。
 *
 * 覆盖:
 * - design.md D3 表四行逐条对照(卡名 / 口径说明 / 端点 / 计数参数 / 下钻 pathname + search);
 * - 下钻路径由 `routes/paths.ts` 常量派生:另有源码扫描用例,断言模型与工作台渲染代码里
 *   不出现 `/supervise...` 路径字面量(页面本体由任务 2.1 交付,文件存在即自动纳入扫描);
 * - 筛选值取契约枚举(`EXPIRING` / `PENDING`),不是页面自造的显示文案。
 */
import { describe, expect, it } from 'vitest'
import {
  SUPERVISE_ARCHIVES_PATH,
  SUPERVISE_CREDIT_PATH,
  SUPERVISE_FUNDS_PATH,
  SUPERVISE_RANKINGS_PATH,
  SUPERVISE_WORKBENCH_PATH,
} from '../../../routes/paths'
import {
  COUNT_QUERY_PARAMS,
  EXPIRING_CERT_STATUS,
  PENDING_RECONCILE_STATUS,
  SUPERVISE_METRICS,
  SUPERVISE_METRIC_KEYS,
  metricCardOf,
} from './metricModel'
import type {
  SuperviseMetricApiId,
  SuperviseMetricKey,
  SuperviseMetricOperation,
  SuperviseMetricService,
} from './metricModel'

/** design.md D3 表的一行(以**独立字面量**重述,不从被测模块反推,否则测试会跟着实现一起错) */
interface D3Card {
  readonly key: SuperviseMetricKey
  readonly name: string
  readonly description: string
  readonly endpoint: {
    readonly apiId: SuperviseMetricApiId
    readonly service: SuperviseMetricService
    readonly operation: SuperviseMetricOperation
  }
  /** 落地页 pathname(D3 表「落地页」列) */
  readonly landPath: string
  /** 计数筛选值(D3 表「参数」列去掉 page / pageSize) */
  readonly filters: Readonly<Record<string, string>>
  /** 下钻查询串(由筛选值编码;无筛选为空串) */
  readonly search: string
}

/** design.md D3 表(:50-55)逐行转写 */
const D3_CARDS: readonly D3Card[] = [
  {
    key: 'certExpiring',
    name: '证照临期',
    description: '临期证照的档案数',
    endpoint: { apiId: 'CRED-3', service: 'cred', operation: 'listMerchantsAudit' },
    landPath: '/supervise/archives',
    filters: { certStatus: 'EXPIRING' },
    search: 'certStatus=EXPIRING',
  },
  {
    key: 'trustedSubjects',
    name: '受信主体',
    description: '信用总览可聚合的主体数',
    endpoint: { apiId: 'CRED-2', service: 'cred', operation: 'listMerchants' },
    landPath: '/supervise/credit',
    filters: {},
    search: '',
  },
  {
    key: 'fundsPending',
    name: '资金待对账',
    description: '待对账流水条数',
    endpoint: { apiId: 'ACC-17', service: 'acc', operation: 'listFundsAudit' },
    landPath: '/supervise/funds',
    filters: { reconcileStatus: 'PENDING' },
    search: 'reconcileStatus=PENDING',
  },
  {
    key: 'rankingEntries',
    name: '榜单条目',
    description: '红黑榜条目总数',
    endpoint: { apiId: 'CRED-14', service: 'cred', operation: 'listRedblack' },
    landPath: '/supervise/rankings',
    filters: {},
    search: '',
  },
]

/** 每张卡的落地页应取的路径常量(证明下钻地址确实由 `routes/paths.ts` 派生) */
const LAND_PATH_CONSTANTS: Readonly<Record<SuperviseMetricKey, string>> = {
  certExpiring: SUPERVISE_ARCHIVES_PATH,
  trustedSubjects: SUPERVISE_CREDIT_PATH,
  fundsPending: SUPERVISE_FUNDS_PATH,
  rankingEntries: SUPERVISE_RANKINGS_PATH,
}

/** 工作台特性目录(模型与后续卡片组件都在这里,扫描范围随之扩大) */
const WORKBENCH_DIR = 'apps/pc/src/features/supervise/workbench'

/** 四卡口径模型(工作台渲染层唯一引用源) */
const MODEL_RELATIVE_PATH = `${WORKBENCH_DIR}/metricModel.ts`

/** 页面本体(任务 2.1 的写域;本用例不要求它此刻存在,存在就必须同样无路径字面量) */
const PAGE_RELATIVE_PATH = 'apps/pc/src/pages/SuperviseWorkbenchPage.tsx'

/** `node:fs` 在本用例里用到的最小接口(`apps/pc` 的 tsconfig 不带 `@types/node`) */
interface NodeFsModule {
  readFileSync(file: string, encoding: 'utf8'): string
  readdirSync(dir: string): readonly string[]
  existsSync(path: string): boolean
  statSync(path: string): { isDirectory(): boolean }
}

/**
 * 找出源码里「值以 `/supervise` 开头的字符串字面量」。
 *
 * 逐字符扫描:先跳过行注释(两个斜杠到行尾)与块注释,再只收单引号 / 双引号 / 反引号
 * 字符串的**内容**。这样三类写法各自归位:
 * - 注释里的路由描述(`// 落地页 /supervise`)不算 —— 那是文档性文字,不是可执行路径;
 * - import 说明符(`'../features/supervise/workbench/data'`)内容以 `.` 开头,不算 ——
 *   目录名恰好含 `supervise` 不等于路由字面量(交付验收实测的误报正来自这两类);
 * - 真正的下钻链接(`'/supervise/archives?certStatus=EXPIRING'`)会被抓到。
 *
 * 不用一条正则了事:正则分不清注释与代码,也分不清 import 说明符与路径值。自证用例把
 * 三类样本都喂给本函数,保证它「抓得到真违规、不误报」。
 */
function findSupervisePathLiterals(source: string): string[] {
  const literalPaths: string[] = []
  let index = 0

  while (index < source.length) {
    const char = source[index]
    const next = source[index + 1]

    // 行注释:跳到行尾(换行符本身不参与判定)
    if (char === '/' && next === '/') {
      const lineEnd = source.indexOf('\n', index + 2)
      index = lineEnd === -1 ? source.length : lineEnd + 1
      continue
    }

    // 块注释:跳到闭合位置(斜杠星号 …… 星号斜杠)
    if (char === '/' && next === '*') {
      const blockEnd = source.indexOf('*/', index + 2)
      index = blockEnd === -1 ? source.length : blockEnd + 2
      continue
    }

    // 字符串字面量:收内容(处理反斜杠转义),只保留以 `/supervise` 开头者
    if (char === "'" || char === '"' || char === '`') {
      const quote = char
      let cursor = index + 1
      let value = ''
      while (cursor < source.length) {
        const current = source[cursor]
        if (current === '\\') {
          value += source[cursor + 1] ?? ''
          cursor += 2
          continue
        }
        if (current === quote) break
        value += current
        cursor += 1
      }
      if (value.startsWith('/supervise')) literalPaths.push(value)
      index = cursor + 1
      continue
    }

    index += 1
  }

  return literalPaths
}

/**
 * `node:fs` 的模块名放在变量里再用动态 import 取:`apps/pc` 的 tsconfig 只带 DOM 类型
 * (没有 `@types/node`),静态 `import 'node:fs'` 会让 `pnpm typecheck` 报 TS2307。
 * 与 `routes/registry.gate.test.ts:132-142` 的既有做法一致,不为此给仓库加依赖。
 */
const NODE_FS_MODULE: string = 'node:fs'

/** 取 `node:fs`(变量形式的动态 import:绕过静态类型解析,见 {@link NODE_FS_MODULE}) */
async function nodeFs(): Promise<NodeFsModule> {
  return (await import(/* @vite-ignore */ NODE_FS_MODULE)) as NodeFsModule
}

/** 抹掉 Windows 盘符前多出来的那个斜杠(POSIX 下没有前导斜杠,正则不匹配) */
function withoutDrivePrefix(path: string): string {
  return path.replace(/^\/(?=[A-Za-z]:)/, '')
}

/** 拼接目录项(统一用 `/`,Windows 也认) */
function joinPath(dir: string, name: string): string {
  return dir.endsWith('/') ? `${dir}${name}` : `${dir}/${name}`
}

/** 进程 cwd(vitest 以仓库根启动);jsdom 下 `process` 仍是 Node 的,但不做静态类型依赖 */
function workingDirectory(): string | null {
  const globalProcess = (globalThis as unknown as { process?: { cwd?: () => string } }).process
  return globalProcess?.cwd?.() ?? null
}

/**
 * 仓库根候选(按优先级):本文件上溯六级即仓库根(不依赖启动目录);进程 cwd 兜底。
 * 只取 `pathname` 而不把 `URL` 对象直接喂给 `fs`:jsdom 的 `URL` 与 Node 的 `URL` 不是同一个类。
 */
function repoRootCandidates(): string[] {
  const candidates = [
    withoutDrivePrefix(decodeURIComponent(new URL('../../../../../../', import.meta.url).pathname)),
  ]
  const cwd = workingDirectory()
  if (cwd !== null) candidates.push(cwd.replace(/\\/g, '/'))
  return candidates
}

/** 读一个仓库相对文件;两个候选都找不到就抛错,避免「没扫到却假装通过」 */
async function readRepoFile(relativePath: string): Promise<string> {
  const fs = await nodeFs()
  const candidates = repoRootCandidates().map((root) => joinPath(root, relativePath))
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return fs.readFileSync(candidate, 'utf8')
  }
  throw new Error(
    `定位仓库文件 ${relativePath} 失败:候选路径都不存在(${candidates.join('、')})。` +
      '本用例拒绝在扫描集合为空时假装通过。',
  )
}

/**
 * 递归收集目录下的源文件:收 `.ts` 与 `.tsx`,排除 `*.test.*` / `*.spec.*`。
 *
 * 递归而不是只 `readdirSync` 一层:工作台将来可能再拆子目录,非递归会让新文件悄悄逃出
 * 门禁;收 `.ts` 是因为取数层与口径层同样不该出现路径字面量(注释由判定函数剥掉)。
 */
function collectSourceFiles(
  fs: NodeFsModule,
  absoluteDir: string,
  relativeDir: string,
): { readonly path: string; readonly source: string }[] {
  const sources: { path: string; source: string }[] = []
  for (const name of fs.readdirSync(absoluteDir)) {
    const absoluteChild = joinPath(absoluteDir, name)
    const relativeChild = `${relativeDir}/${name}`
    if (fs.statSync(absoluteChild).isDirectory()) {
      sources.push(...collectSourceFiles(fs, absoluteChild, relativeChild))
      continue
    }
    if (!/\.(ts|tsx)$/.test(name) || name.includes('.test.') || name.includes('.spec.')) continue
    sources.push({ path: relativeChild, source: fs.readFileSync(absoluteChild, 'utf8') })
  }
  return sources
}

/**
 * 门禁扫描范围:工作台特性目录(递归,`.ts` + `.tsx`,排除测试)+ 页面本体。
 *
 * 集合不允许为空,也不允许漏掉页面与卡片:用例另以 `expect(scanned.length).toBeGreaterThan(0)`
 * 与三条 `toContain` 钉住(模型 / `WorkbenchMetricCard.tsx` / `SuperviseWorkbenchPage.tsx`),
 * 避免「扫空集合却全绿」。
 */
async function workbenchRenderSources(): Promise<
  { readonly path: string; readonly source: string }[]
> {
  const fs = await nodeFs()
  for (const root of repoRootCandidates()) {
    const dir = joinPath(root, WORKBENCH_DIR)
    if (!fs.existsSync(dir)) continue

    const sources = collectSourceFiles(fs, dir, WORKBENCH_DIR)
    const pageFile = joinPath(root, PAGE_RELATIVE_PATH)
    if (fs.existsSync(pageFile)) {
      sources.push({ path: PAGE_RELATIVE_PATH, source: fs.readFileSync(pageFile, 'utf8') })
    }
    return sources
  }
  throw new Error(
    `定位工作台渲染目录 ${WORKBENCH_DIR} 失败:候选路径都不存在(${repoRootCandidates().join('、')})。`,
  )
}

describe('四卡键、名称与口径说明(spec「四页入口概览」;design D3)', () => {
  it('四张卡的键按 D3 表顺序登记,且与导出的键集合一致', () => {
    expect(SUPERVISE_METRICS.map((metric) => metric.key)).toEqual(D3_CARDS.map((card) => card.key))
    expect(SUPERVISE_METRICS.map((metric) => metric.key)).toEqual([...SUPERVISE_METRIC_KEYS])
    expect(SUPERVISE_METRICS).toHaveLength(4)
  })

  it('卡名与口径说明逐字对 D3 表(不改写措辞)', () => {
    for (const expected of D3_CARDS) {
      const card = metricCardOf(expected.key)
      expect(card.name, `${expected.key} 的卡名`).toBe(expected.name)
      expect(card.description, `${expected.key} 的口径说明`).toBe(expected.description)
    }
  })
})

describe('端点和计数参数(spec「计数与落地页同一口径」;design D2 / D3)', () => {
  it('四张卡的端点标识(编号 / 服务 / 操作名)与 D3 表逐条一致', () => {
    for (const expected of D3_CARDS) {
      expect(metricCardOf(expected.key).endpoint, `${expected.key} 的端点`).toEqual(
        expected.endpoint,
      )
    }
  })

  it('计数参数固定 page=1&pageSize=1,再叠加 D3 表筛选值', () => {
    expect(COUNT_QUERY_PARAMS).toEqual({ page: 1, pageSize: 1 })
    for (const expected of D3_CARDS) {
      expect(metricCardOf(expected.key).params, `${expected.key} 的计数参数`).toEqual({
        page: 1,
        pageSize: 1,
        ...expected.filters,
      })
    }
  })

  it('筛选值取契约枚举:EXPIRING / PENDING;另两卡不带筛选', () => {
    expect(EXPIRING_CERT_STATUS).toBe('EXPIRING')
    expect(PENDING_RECONCILE_STATUS).toBe('PENDING')
    expect(metricCardOf('certExpiring').filters).toEqual({ certStatus: 'EXPIRING' })
    expect(metricCardOf('fundsPending').filters).toEqual({ reconcileStatus: 'PENDING' })
    expect(metricCardOf('trustedSubjects').filters).toEqual({})
    expect(metricCardOf('rankingEntries').filters).toEqual({})
  })

  it('计数参数与下钻筛选同一份来源:params 去掉分页后等于 filters', () => {
    for (const expected of D3_CARDS) {
      const card = metricCardOf(expected.key)
      const { page, pageSize, ...filterParams } = card.params
      expect({ page, pageSize }, `${expected.key} 的分页`).toEqual({ page: 1, pageSize: 1 })
      expect(filterParams, `${expected.key} 的筛选参数`).toEqual(card.filters)
    }
  })
})

describe('下钻路径与筛选参数(spec「下钻保留筛选条件」;design D4)', () => {
  it('下钻 pathname 由 paths.ts 常量派生,并等于 D3 表落地页', () => {
    for (const expected of D3_CARDS) {
      const { drilldown } = metricCardOf(expected.key)
      expect(drilldown.pathname, `${expected.key} 的下钻路径常量`).toBe(
        LAND_PATH_CONSTANTS[expected.key],
      )
      expect(drilldown.pathname, `${expected.key} 的 D3 落地页`).toBe(expected.landPath)
    }
  })

  it('下钻 search 与 D3 表筛选参数逐条一致(无筛选时为空串)', () => {
    for (const expected of D3_CARDS) {
      expect(metricCardOf(expected.key).drilldown.search, `${expected.key} 的查询串`).toBe(
        expected.search,
      )
    }
  })

  it('下钻 href 可直接用作链接:有筛选带 `?` 查询串,无筛选等于 pathname', () => {
    for (const expected of D3_CARDS) {
      const { drilldown } = metricCardOf(expected.key)
      const expectedHref =
        expected.search === '' ? expected.landPath : `${expected.landPath}?${expected.search}`
      expect(drilldown.href, `${expected.key} 的下钻链接`).toBe(expectedHref)
    }
    expect(metricCardOf('certExpiring').drilldown.href).toBe(
      `${SUPERVISE_ARCHIVES_PATH}?certStatus=EXPIRING`,
    )
    expect(metricCardOf('fundsPending').drilldown.href).toBe(
      `${SUPERVISE_FUNDS_PATH}?reconcileStatus=PENDING`,
    )
  })

  it('未登记的键报错,不返回 undefined 让渲染层静默留白', () => {
    expect(() => metricCardOf('bogus' as SuperviseMetricKey)).toThrow('未登记的监管工作台指标')
  })
})

describe('路径常量与路径字面量门禁(任务 1.2 验证项)', () => {
  it('paths.ts 的监管端常量逐条等于注册表 path 字段(registry.ts:302/303/305/311/324)', () => {
    expect(SUPERVISE_WORKBENCH_PATH).toBe('/supervise')
    expect(SUPERVISE_ARCHIVES_PATH).toBe('/supervise/archives')
    expect(SUPERVISE_CREDIT_PATH).toBe('/supervise/credit')
    expect(SUPERVISE_FUNDS_PATH).toBe('/supervise/funds')
    expect(SUPERVISE_RANKINGS_PATH).toBe('/supervise/rankings')
  })

  it('metricModel.ts 内不出现 /supervise 路径字面量(全部经 paths.ts 常量)', async () => {
    const source = await readRepoFile(MODEL_RELATIVE_PATH)
    const violations = findSupervisePathLiterals(source)
    expect(
      violations,
      `${MODEL_RELATIVE_PATH} 出现 /supervise 路径字面量:${violations.join('、')}`,
    ).toEqual([])
  })

  it('扫描集合非空且覆盖页面本体与卡片组件,其中不出现 /supervise 路径字面量', async () => {
    const sources = await workbenchRenderSources()
    const scanned = sources.map((entry) => entry.path)
    expect(scanned.length, `扫描集合为空:${scanned.join('、') || '无'}`).toBeGreaterThan(0)
    expect(scanned).toContain(MODEL_RELATIVE_PATH)
    expect(scanned).toContain(`${WORKBENCH_DIR}/WorkbenchMetricCard.tsx`)
    expect(scanned).toContain(PAGE_RELATIVE_PATH)

    for (const entry of sources) {
      const violations = findSupervisePathLiterals(entry.source)
      expect(
        violations,
        `${entry.path} 出现 /supervise 路径字面量:${violations.join('、')};本次扫描:${scanned.join('、')}`,
      ).toEqual([])
    }
  })

  it('自证:抓得到真路径字面量,不误报 import 说明符与注释', () => {
    const sample = [
      "const href = '/supervise/archives?certStatus=EXPIRING'",
      'const funds = `/supervise/funds?reconcileStatus=PENDING`',
      'const home = "/supervise"',
      "import { useWorkbenchMetrics } from '../features/supervise/workbench/data'",
      "import { SUPERVISE_METRICS } from '../features/supervise/workbench/metricModel'",
      '// 路由 /supervise 的页面本体',
      '/* 落地页 /supervise/credit 与 /supervise/rankings */',
      "const testId = 'supervise-workbench-metric-${key}'",
    ].join('\n')

    expect(findSupervisePathLiterals(sample)).toEqual([
      '/supervise/archives?certStatus=EXPIRING',
      '/supervise/funds?reconcileStatus=PENDING',
      '/supervise',
    ])
  })
})