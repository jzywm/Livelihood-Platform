/**
 * SSR 渲染入口(tasks 3.4 的验收路径)。
 *
 * jsdom 没有 canvas,不能靠 canvas 断言;ECharts 5 的 SSR 能力
 * (`init(null, theme, { renderer: 'svg', ssr: true, width, height })` + `renderToSVGString()`)
 * 直接产出 SVG 字符串,测试据此断言「有序列路径/文本」与「配色取自语义令牌」。
 * 同一入口也可用于 Node 侧导出图表快照,故不放在测试文件里。
 */
import { CHART_THEME_NAME, init } from './echarts'
import type { ChartOption } from './echarts'

export interface ChartSize {
  width: number
  height: number
}

const DEFAULT_SIZE: ChartSize = { width: 640, height: 320 }

/** 一次性渲染静态 SVG:内部实例用完即销毁,不挂在 DOM 上 */
export function renderChartToSVGString(option: ChartOption, size: ChartSize = DEFAULT_SIZE): string {
  const chart = init(null, CHART_THEME_NAME, {
    renderer: 'svg',
    ssr: true,
    width: size.width,
    height: size.height,
  })
  try {
    // 静态快照不需要进场动画
    chart.setOption({ animation: false, ...option })
    return chart.renderToSVGString()
  } finally {
    chart.dispose()
  }
}
