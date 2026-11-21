/**
 * 图表薄封装(tasks 3.4,design.md D6):页面只经本组件画图,MUST NOT 直连 ECharts
 * (spec「组件库与主题的唯一入口」)。
 *
 * 三件事:按需注册由 `./echarts` 完成并注册令牌主题;首帧尺寸兜底 + ResizeObserver 跟随容器;
 * loading 走 ECharts 的 loading 层,保留上一帧不闪白(`apps/docs/03` §4)。
 */
import { useEffect, useRef } from 'react'
import { CHART_THEME_NAME, init } from './echarts'
import type { ChartInstance, ChartOption } from './echarts'
import { useChartTheme } from './theme'

/** 容器量不到尺寸时的兜底宽度(隐藏容器 / jsdom);真实布局下由 ResizeObserver 接管 */
const FALLBACK_WIDTH = 640

const DEFAULT_HEIGHT = 320

export interface ChartProps {
  /** ECharts 配置;系列配色不必手写,由注册主题按语义令牌分发 */
  option: ChartOption
  /** 容器高度,单位 px */
  height?: number
  /** 数据加载中:叠 loading 层,不清空上一帧 */
  loading?: boolean
  /** 图表可访问名称(容器 `role="img"` 的可读描述) */
  ariaLabel?: string
}

export function Chart({ option, height = DEFAULT_HEIGHT, loading = false, ariaLabel }: ChartProps) {
  const theme = useChartTheme()
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<ChartInstance | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const chart = init(container, CHART_THEME_NAME, {
      renderer: 'svg',
      width: container.clientWidth || FALLBACK_WIDTH,
      height: container.clientHeight || height,
    })
    chartRef.current = chart
    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(container)
    return () => {
      observer.disconnect()
      chart.dispose()
      chartRef.current = null
    }
    // height 只参与首帧兜底尺寸;改高即重建实例,避免半张图停在旧尺寸
  }, [height])

  useEffect(() => {
    chartRef.current?.setOption(option, { notMerge: true })
  }, [option])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    if (loading) {
      chart.showLoading('default', {
        text: '加载中',
        color: theme.palette[0],
        textColor: theme.textColor,
        maskColor: theme.backgroundColor,
      })
      return
    }
    chart.hideLoading()
  }, [loading, theme])

  return <div ref={containerRef} role="img" aria-label={ariaLabel} aria-busy={loading} style={{ width: '100%', height }} />
}
