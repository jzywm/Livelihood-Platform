/**
 * 主入口导出清单测试(tasks 1.10 / 2.4 / `apps/docs/05` §8.1 判据一)。
 *
 * 锁四件事:
 * 1. 令牌 + 基础组件 + 七类外壳容器(含 Feedback)全部经 `@minsheng/ui` 主入口可达——
 *    名字清单硬编码,任何一行再导出被误删都会在这里失败;本轮补入 `Icon` / `PageLayout` /
 *    `SectionTitle` 三个运行时导出(主入口早已导出,此前清单未覆盖,缺回归保护);
 * 2. tasks 2.4 新增的图标层 8 个具名图标与第 1、2 组 6 个组件导出名同样硬编码在清单里,
 *    且 8 个图标逐个断言为函数(防止被同名类型或值遮蔽);
 * 3. 主入口 MUST NOT 引入 `./charts`:子入口的任何导出名都不得出现在主入口的运行时键里,
 *    否则 eager 引用主入口的应用根(挂 UiThemeProvider)会把 echarts 拖进首屏 chunk。
 * 4. 变更 `add-backoffice-data-table` 的接线:列 DSL(五个工厂 + `toAntdColumns` +
 *    `TEXT_PLACEHOLDER`)、组合件 `DataTable` 与 `Form` 的意图键形态(含类型层判据)都必须经
 *    主入口可取,漏接一行先在这里失败。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup } from '@testing-library/react'
import * as ui from './index'

afterEach(cleanup)

/** tasks 1.10 + tasks 2.4 的导出清单:名字硬编码,缺一件即败 */
const MAIN_ENTRY_EXPORTS = [
  'UiThemeProvider',
  'antdTheme',
  'designTokens',
  'Table',
  'Form',
  'Modal',
  'Empty',
  'Spin',
  'Pagination',
  'Skeleton',
  'StatusBadge',
  'Timeline',
  'PageContainer',
  'AppHeader',
  'SideNav',
  'Drawer',
  'DangerConfirm',
  'useFeedback',
  'Upload',
  // tasks 2.4 · 图标层 8 个具名图标(状态 5 档 + 核验 3 档)
  'StatusSuccessIcon',
  'StatusPrimaryIcon',
  'StatusWarningIcon',
  'StatusErrorIcon',
  'StatusNeutralIcon',
  'VerifyPendingIcon',
  'VerifyCompliantIcon',
  'VerifyAbnormalIcon',
  // tasks 2.4 · 第 1、2 组新增件的 6 个导出名
  'FilterBar',
  'BatchActionBar',
  'createAmountColumn',
  'ArchiveCard',
  'DisclosureTable',
  'KpiCard',
  // tasks 3.4 · 实体卡片底座(五槽位只提供结构)
  'EntityCard',
  // tasks 3.5 · 信用分档位映射与主题令牌读取出口(收敛后首页不再持有阈值与色值)
  'CREDIT_TIER_TONE',
  'creditToneColor',
  'useThemeToken',
  // tasks 3.2 / 3.3 收口 · 榜单列表与信用分展示(此前只有深路径,页面层取不到)
  'RankList',
  'CreditScore',
  // tasks 2.2 / 3.2 · 通用图标件与页面版式件(本轮补入清单:此前主入口已导出但缺回归保护,
  // 再导出被误删时无人失败;SectionTitle 与 PageLayout 同文件导出,一并锁住)
  'Icon',
  'PageLayout',
  'SectionTitle',
  // 变更 add-backoffice-data-table · 导出面接线(tasks 1.1 / 1.2 / 2.1 / 3.1):
  // 列 DSL 映射层与占位符、组合件、本变更新增的四个列工厂(createAmountColumn 见上方清单)。
  'DataTable',
  'toAntdColumns',
  'TEXT_PLACEHOLDER',
  'createTextColumn',
  'createStatusColumn',
  'createDateColumn',
  'createActionColumn',
] as const

/**
 * 本变更的五个列工厂(tasks 1.2 / design.md D6):单独列出以便逐名断言为函数,
 * 并锁定 `createAmountColumn` 确实经主入口可达(它由 `./components/amountColumn` 显式再导出)。
 */
const COLUMN_FACTORIES = [
  'createTextColumn',
  'createStatusColumn',
  'createDateColumn',
  'createAmountColumn',
  'createActionColumn',
] as const

/** tasks 2.4:图标层的 8 个具名图标,单独列出以便逐名断言类型为函数 */
const ICON_EXPORTS = [
  'StatusSuccessIcon',
  'StatusPrimaryIcon',
  'StatusWarningIcon',
  'StatusErrorIcon',
  'StatusNeutralIcon',
  'VerifyPendingIcon',
  'VerifyCompliantIcon',
  'VerifyAbnormalIcon',
] as const

/** `./charts/index.ts` 的运行时导出(纯类型不计),charts 守门的对照名单 */
const CHARTS_SUBENTRY_EXPORTS = ['Chart', 'renderChartToSVGString', 'chartTheme', 'useChartTheme'] as const

/** 类型层断言的样板行类型(只用于编译期判据,不参与运行时) */
interface DemoRow {
  readonly id: string
}

/**
 * 类型层判据(变更 add-backoffice-data-table 的导出面接线,编译期生效):
 * 任一形态被破坏都会让 `pnpm typecheck` 先于运行失败。
 */

/** 五个列工厂的返回值必须全是窄列 `DataColumn<T>`(design.md D1:页面不接触底层列类型) */
type FactoriesProduceDataColumn = [
  ReturnType<typeof ui.createTextColumn<DemoRow>>,
  ReturnType<typeof ui.createStatusColumn<DemoRow>>,
  ReturnType<typeof ui.createDateColumn<DemoRow>>,
  ReturnType<typeof ui.createAmountColumn<DemoRow>>,
  ReturnType<typeof ui.createActionColumn<DemoRow>>,
] extends [
  ui.DataColumn<DemoRow>,
  ui.DataColumn<DemoRow>,
  ui.DataColumn<DemoRow>,
  ui.DataColumn<DemoRow>,
  ui.DataColumn<DemoRow>,
]
  ? true
  : false

/** `DataTable` 的列只接 `DataColumn`(design.md D1、D3) */
type DataTableTakesNarrowColumns =
  ui.DataTableProps<DemoRow>['columns'] extends readonly ui.DataColumn<DemoRow>[] ? true : false

/** `Form` 的对外形态带 `intentKey`(tasks 3.1 / design.md D5) */
type FormTakesIntentKey = ui.FormProps<{ phone: string }> extends { readonly intentKey?: string }
  ? true
  : false

/** `Form` 的提交回调第二参数携带意图键(design.md 实现期裁决的 `onFinish(values, { intentKey })`) */
type FormFinishCarriesIntentKey = ui.FormFinish<{ phone: string }> extends (
  values: { phone: string },
  context: { intentKey: string },
) => void
  ? true
  : false

describe('主入口导出清单(tasks 1.10 / 2.4)', () => {
  it('令牌、基础组件与七类外壳容器全部从主入口导出', () => {
    for (const name of MAIN_ENTRY_EXPORTS) {
      expect(ui).toHaveProperty(name)
    }
  })

  it('图标层的 8 个具名图标均可从主入口取得且为函数', () => {
    const entry = ui as unknown as Record<string, unknown>

    for (const name of ICON_EXPORTS) {
      expect(typeof entry[name]).toBe('function')
    }
  })

  it('列 DSL、DataTable 与表单意图键形态均可从主入口取得', () => {
    const entry = ui as unknown as Record<string, unknown>

    // 五个列工厂与映射层是函数;占位符是运行时值(不是类型),页面可直接用于自定义列
    for (const name of COLUMN_FACTORIES) {
      expect(typeof entry[name]).toBe('function')
    }
    expect(typeof entry.toAntdColumns).toBe('function')
    expect(entry.TEXT_PLACEHOLDER).toBe('—')

    // 类型层判据:工厂产窄列、DataTable 只收窄列、Form 带 intentKey 且提交回调携带它。
    // 判据类型若不是 true,下面的赋值会编译失败(`pnpm typecheck` 兜底)。
    const factoriesNarrow: FactoriesProduceDataColumn = true
    const dataTableNarrow: DataTableTakesNarrowColumns = true
    const formTakesIntentKey: FormTakesIntentKey = true
    const formFinishCarriesIntentKey: FormFinishCarriesIntentKey = true

    expect([factoriesNarrow, dataTableNarrow, formTakesIntentKey, formFinishCarriesIntentKey]).toEqual([
      true,
      true,
      true,
      true,
    ])
  })

  it('表单提交上下文、金额列选项与底层列逃生舱的类型均可从主入口引用', () => {
    // 编译期判据:下面三个类型别名若主入口没导出对应类型,`pnpm typecheck` 会先失败——
    // 这是「类型经 `@minsheng/ui` 可达」的实证,不是注释声明;运行期再断言实现确实照此落地。
    type FormContextFromEntry = ui.FormSubmitContext
    type AmountOptionsFromEntry = ui.AmountColumnOptions<DemoRow>
    type EscapeHatchFromEntry = ui.TableColumn<DemoRow>

    const context: FormContextFromEntry = { intentKey: 'intent-001' }
    const amountOptions: AmountOptionsFromEntry = {
      key: 'amount',
      title: '金额',
      getValue: (row) => row.id,
    }
    // 逃生舱(design.md D1):底层列类型仍可从主入口显式取用,`dataIndex` 原样可写
    const escapeHatch: EscapeHatchFromEntry = { key: 'id', dataIndex: 'id', title: '编号' }

    expect(context.intentKey).toBe('intent-001')
    expect(amountOptions.key).toBe('amount')
    expect(escapeHatch).toMatchObject({ dataIndex: 'id' })
  })

  it('主入口不引入 ./charts,子入口任何导出名都不得经主入口出现', () => {
    const keys = Object.keys(ui)

    // 05 §8.1 判据一:主入口再导出 ./charts 的任何内容,首屏必带 echarts
    expect(keys).not.toContain('Chart')
    expect(keys).not.toContain('ChartExample')
    for (const name of CHARTS_SUBENTRY_EXPORTS) {
      expect(keys).not.toContain(name)
    }
    // 反向兜底:任何键名不得含 Chart 字样(拦住 SuperviseChartExample 一类示例件混入主入口)
    expect(keys.some((key) => key.includes('Chart'))).toBe(false)
  })
})
