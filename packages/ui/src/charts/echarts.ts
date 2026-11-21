/**
 * ECharts 按需引入 + 令牌主题注册(tasks 3.4)。
 *
 * 按需引入(design.md D6、`apps/docs/05` §8 控制包体积):只从 `echarts/core` 取 `use`/`init`,
 * 显式注册本包用到的 charts / components / renderer,**不** `import * as echarts from 'echarts'`
 * (全量包会把所有图表类型与 canvas 渲染器一并打进来)。
 *
 * 渲染器只注册 SVG:同一渲染器可用于浏览器与 SSR,jsdom 下也能出图(测试与运行时同构)。
 * 新增图表类型时在此追加注册并同步扩展 `ChartOption`,不要在页面侧补注册。
 */
import { BarChart, LineChart } from 'echarts/charts'
import type { BarSeriesOption, LineSeriesOption } from 'echarts/charts'
import { GridComponent, LegendComponent, TitleComponent, TooltipComponent } from 'echarts/components'
import type {
  GridComponentOption,
  LegendComponentOption,
  TitleComponentOption,
  TooltipComponentOption,
} from 'echarts/components'
import { init, registerTheme, use } from 'echarts/core'
import type { ComposeOption, EChartsType } from 'echarts/core'
import { SVGRenderer } from 'echarts/renderers'
import { chartTheme, toEchartsTheme } from './theme'

/** 注册到 ECharts 全局的主题名;组件与 SSR 入口共用,保证两边配色同源 */
export const CHART_THEME_NAME = 'minsheng-tokens'

use([LineChart, BarChart, GridComponent, TooltipComponent, LegendComponent, TitleComponent, SVGRenderer])

registerTheme(CHART_THEME_NAME, toEchartsTheme(chartTheme))

/** 本包声明支持的 option 形状:只含已注册的类型,注册不到的图表编译期就报错 */
export type ChartOption = ComposeOption<
  | LineSeriesOption
  | BarSeriesOption
  | GridComponentOption
  | TooltipComponentOption
  | LegendComponentOption
  | TitleComponentOption
>

/** ECharts 实例类型(避免页面从 echarts 直接引类型) */
export type ChartInstance = EChartsType

export { init }
