/**
 * 设计令牌 → ECharts 主题的适配层(tasks 3.4,design.md D6「ECharts 5 + 薄封装」)。
 *
 * 约束(spec 平台前端工程 ·「组件库与主题的唯一入口」):
 * - 取值全部来自 `../tokens/tokens` 的语义令牌,本文件 0 处色值字面量;
 * - 与 `antdTheme` 共用同一数值源:改 `tokens.ts` 一处,组件与图表同步变色,
 *   页面 MUST NOT 在图表 option 里写死颜色(spec「令牌改动一处全局生效」)。
 */
import { useMemo } from 'react'
import { designTokens } from '../tokens/tokens'

/** 图表侧需要的令牌子集(由 `toEchartsTheme` 转成 ECharts 的 theme 对象) */
export interface ChartTheme {
  /** 系列默认取色,顺序即 ECharts 的 `color` 数组 */
  palette: string[]
  /** 图表底 */
  backgroundColor: string
  /** 主文字(标题 / 图例 / 强调文本) */
  textColor: string
  /** 次要文字(轴标签 / 图例文本) */
  textSecondaryColor: string
  /** 轴线与边框 */
  axisLineColor: string
  /** 网格分割线 */
  splitLineColor: string
  /** 正文字号(px,取自字号阶梯) */
  fontSize: number
  /** 辅助字号(px,取自字号阶梯) */
  fontSizeSm: number
}

/** 令牌值形如 `14px`,ECharts 的 fontSize 要纯数字 */
function num(value: string): number {
  return Number.parseInt(value, 10)
}

/**
 * 令牌主题。色板顺序:品牌色 → 辅色 → 状态语义色,前两位分别给主序列与对照序列
 * (监管看板的「办件量 / 预警数」即此顺序)。
 */
export const chartTheme: ChartTheme = {
  palette: [
    designTokens.color.primary,
    designTokens.color.accent,
    designTokens.color.success,
    designTokens.color.warning,
    designTokens.color.error,
    designTokens.color.info,
    designTokens.color.primaryHover,
    designTokens.color.primaryActive,
  ],
  backgroundColor: designTokens.color.bgContainer,
  textColor: designTokens.color.text,
  textSecondaryColor: designTokens.color.textSecondary,
  axisLineColor: designTokens.color.border,
  splitLineColor: designTokens.color.divider,
  fontSize: num(designTokens.fontSize.md),
  fontSizeSm: num(designTokens.fontSize.sm),
}

/**
 * 转成 ECharts 的 theme 对象(键名取 ECharts 5 的 theme 约定:
 * `color` / `textStyle` / `categoryAxis` / `valueAxis` / `legend` / `tooltip`),值全部来自 `ChartTheme`。
 */
export function toEchartsTheme(theme: ChartTheme = chartTheme) {
  return {
    color: theme.palette,
    backgroundColor: theme.backgroundColor,
    textStyle: { color: theme.textColor, fontSize: theme.fontSize },
    title: {
      textStyle: { color: theme.textColor, fontSize: theme.fontSize },
      subtextStyle: { color: theme.textSecondaryColor, fontSize: theme.fontSizeSm },
    },
    categoryAxis: {
      axisLine: { lineStyle: { color: theme.axisLineColor } },
      axisLabel: { color: theme.textSecondaryColor, fontSize: theme.fontSizeSm },
      splitLine: { lineStyle: { color: theme.splitLineColor } },
    },
    valueAxis: {
      axisLine: { lineStyle: { color: theme.axisLineColor } },
      axisLabel: { color: theme.textSecondaryColor, fontSize: theme.fontSizeSm },
      splitLine: { lineStyle: { color: theme.splitLineColor } },
    },
    legend: { textStyle: { color: theme.textSecondaryColor, fontSize: theme.fontSizeSm } },
    tooltip: {
      backgroundColor: theme.backgroundColor,
      borderColor: theme.axisLineColor,
      textStyle: { color: theme.textColor, fontSize: theme.fontSizeSm },
    },
  }
}

/** React 侧的主题入口:组件与页面只拿这一份,不复制令牌值 */
export function useChartTheme(): ChartTheme {
  return useMemo(() => chartTheme, [])
}
