/**
 * 主入口导出清单测试(tasks 1.10 / 2.4 / `apps/docs/05` §8.1 判据一)。
 *
 * 锁三件事:
 * 1. 令牌 + 基础组件 + 七类外壳容器(含 Feedback)全部经 `@minsheng/ui` 主入口可达——
 *    名字清单硬编码,任何一行再导出被误删都会在这里失败;本轮补入 `Icon` / `PageLayout` /
 *    `SectionTitle` 三个运行时导出(主入口早已导出,此前清单未覆盖,缺回归保护);
 * 2. tasks 2.4 新增的图标层 8 个具名图标与第 1、2 组 6 个组件导出名同样硬编码在清单里,
 *    且 8 个图标逐个断言为函数(防止被同名类型或值遮蔽);
 * 3. 主入口 MUST NOT 引入 `./charts`:子入口的任何导出名都不得出现在主入口的运行时键里,
 *    否则 eager 引用主入口的应用根(挂 UiThemeProvider)会把 echarts 拖进首屏 chunk。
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
