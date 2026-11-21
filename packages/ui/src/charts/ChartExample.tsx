/**
 * 监管看板示例图表(tasks 3.4 的验收载体):折线(办件量)+ 柱状(预警数)。
 *
 * 配色不写在 option 里 —— 全部由 `./echarts` 注册的令牌主题提供,
 * 故改 `tokens.ts` 的主色/辅色,三条序列同步变色。
 * 数据为静态样例:后端数据属 3.3 的范围,本文件不接请求。
 *
 * 待补充:与监管布局(/supervise)的集成待 3.1 的路由布局落地后接入,
 * 本任务只在包内证明「可渲染」,不改 apps/pc。
 */
import { Chart } from './Chart'
import type { ChartOption } from './echarts'

export interface SuperviseChartExampleProps {
  /** 容器高度,单位 px */
  height?: number
  /** 数据加载中 */
  loading?: boolean
}

/** 近六个月的样例数据(办件量 / 预警数) */
const MONTHS = ['7月', '8月', '9月', '10月', '11月', '12月']
const HANDLED = [128, 156, 141, 172, 168, 190]
const WARNINGS = [12, 9, 15, 8, 11, 7]

/** 示例 option;测试直接取它做 SSR 渲染断言 */
export function buildSuperviseExampleOption(): ChartOption {
  return {
    tooltip: { trigger: 'axis' },
    legend: { data: ['办件量', '预警数'] },
    grid: { left: 8, right: 8, top: 40, bottom: 8, containLabel: true },
    xAxis: { type: 'category', data: MONTHS },
    yAxis: { type: 'value' },
    series: [
      { name: '办件量', type: 'line', smooth: true, data: HANDLED },
      { name: '预警数', type: 'bar', data: WARNINGS },
    ],
  }
}

export function SuperviseChartExample({ height = 320, loading = false }: SuperviseChartExampleProps) {
  return (
    <Chart
      option={buildSuperviseExampleOption()}
      height={height}
      loading={loading}
      ariaLabel="监管看板示例:近六月办件量与预警数"
    />
  )
}
