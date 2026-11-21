/**
 * 图表子入口 `@minsheng/ui/charts`(tasks 3.4、`apps/docs/05` §8.1 判据一)。
 *
 * 为什么单列:本目录的 `echarts.ts` 顶层执行 `use([...])` 与 `registerTheme(...)`,是模块副作用;
 * 只要它被主入口 `../index` 静态可达,Rollup 就必须保留它,于是任何 eager 引用主入口的地方
 * (应用根挂载 `UiThemeProvider`)都会把 echarts 打进首屏 chunk。故主入口 MUST NOT 再导出本目录,
 * 图表只经本子入口取用,且只出现在懒加载区域。
 */
export { Chart } from './Chart'
export type { ChartProps } from './Chart'
export type { ChartOption } from './echarts'
export { renderChartToSVGString } from './ssr'
export type { ChartSize } from './ssr'
export { chartTheme, useChartTheme } from './theme'
export type { ChartTheme } from './theme'
