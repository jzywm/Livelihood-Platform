import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { designTokens } from '../tokens/tokens'
import { CHART_THEME_NAME } from './echarts'
import { Chart, chartTheme, renderChartToSVGString, useChartTheme } from './index'
import { SuperviseChartExample, buildSuperviseExampleOption } from './ChartExample'
import { toEchartsTheme } from './theme'

afterEach(cleanup)

beforeAll(() => {
  // jsdom 没有 canvas:ECharts 靠 canvas 量文本宽,给一个纯文本测量桩,
  // 否则每条轴标签都会触发 "Not implemented: HTMLCanvasElement.prototype.getContext"。
  HTMLCanvasElement.prototype.getContext = function getContextStub() {
    return { measureText: (text: string) => ({ width: text.length * 7 }) } as unknown as CanvasRenderingContext2D
  } as unknown as HTMLCanvasElement['getContext']
})

/** SVG 里出现的 6 位十六进制色值(小写归一便于比对) */
function hexColorsIn(svg: string): string[] {
  return [...svg.matchAll(/#[0-9a-fA-F]{6}/g)].map((match) => match[0].toLowerCase())
}

describe('ECharts 薄封装(tasks 3.4 验证路径)', () => {
  it('SSR 渲染出序列路径与文本(jsdom 无 canvas 也能出图)', () => {
    const svg = renderChartToSVGString(buildSuperviseExampleOption())

    expect(svg.startsWith('<svg')).toBe(true)
    expect(svg).toContain('<path')
    // 图例 / 轴标签文本:证明布局与文本都走完了
    expect(svg).toContain('办件量')
    expect(svg).toContain('预警数')
  })

  it('SVG 里的每一个色值都来自 tokens.ts,没有字面色值', () => {
    const svg = renderChartToSVGString(buildSuperviseExampleOption())
    const tokenColors = new Set(Object.values(designTokens.color).map((value) => value.toLowerCase()))
    const used = hexColorsIn(svg)

    expect(used.length).toBeGreaterThan(0)
    expect(used.filter((color) => !tokenColors.has(color))).toEqual([])
  })

  it('主序列取主色、对照序列取辅色(色板顺序来自语义令牌)', () => {
    const svg = renderChartToSVGString(buildSuperviseExampleOption())

    expect(chartTheme.palette[0]).toBe(designTokens.color.primary)
    expect(chartTheme.palette[1]).toBe(designTokens.color.accent)
    expect(svg.toLowerCase()).toContain(designTokens.color.primary.toLowerCase())
    expect(svg.toLowerCase()).toContain(designTokens.color.accent.toLowerCase())
  })

  it('尺寸参数生效:同时约束 viewBox 与输出宽度', () => {
    const svg = renderChartToSVGString(buildSuperviseExampleOption(), { width: 320, height: 200 })

    expect(svg).toContain('width="320"')
    expect(svg).toContain('height="200"')
  })

  it('toEchartsTheme 把令牌映射到 ECharts 的 theme 键', () => {
    const theme = toEchartsTheme()

    expect(theme.color).toEqual(chartTheme.palette)
    expect(theme.backgroundColor).toBe(designTokens.color.bgContainer)
    expect(theme.textStyle.color).toBe(designTokens.color.text)
    expect(theme.categoryAxis.axisLabel.color).toBe(designTokens.color.textSecondary)
    expect(theme.valueAxis.splitLine.lineStyle.color).toBe(designTokens.color.divider)
    expect(theme.legend.textStyle.color).toBe(designTokens.color.textSecondary)
    expect(theme.tooltip.borderColor).toBe(designTokens.color.border)
    expect(CHART_THEME_NAME).toBe('minsheng-tokens')
  })

  it('useChartTheme 返回与 tokens.ts 同源的令牌主题', () => {
    function Probe() {
      const theme = useChartTheme()
      return <span>{theme.palette.join(' ')}</span>
    }

    const { container } = render(<Probe />)

    expect(container.textContent).toBe(chartTheme.palette.join(' '))
    expect(container.textContent).toContain(designTokens.color.primary)
  })

  it('Chart 组件挂载后以 SVG 渲染,并提供可访问名称', () => {
    const { container } = render(<Chart option={buildSuperviseExampleOption()} height={240} ariaLabel="办件量趋势" />)
    const root = container.querySelector('[role="img"]')

    expect(root?.getAttribute('aria-label')).toBe('办件量趋势')
    expect(root?.getAttribute('aria-busy')).toBe('false')
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.textContent).toContain('办件量')
  })

  it('loading 为真时叠 loading 层且不清空图表,恢复后撤掉', () => {
    const { container, rerender } = render(<Chart option={buildSuperviseExampleOption()} height={240} />)

    rerender(<Chart option={buildSuperviseExampleOption()} height={240} loading />)

    expect(container.querySelector('[role="img"]')?.getAttribute('aria-busy')).toBe('true')
    expect(container.querySelector('svg')).not.toBeNull()

    rerender(<Chart option={buildSuperviseExampleOption()} height={240} />)

    expect(container.querySelector('[role="img"]')?.getAttribute('aria-busy')).toBe('false')
  })

  it('容器已量出尺寸时按实测尺寸初始化,不走兜底宽度', () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 300 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 200 })
    try {
      const { container } = render(<Chart option={buildSuperviseExampleOption()} height={240} />)
      const svg = container.querySelector('svg')

      expect(svg?.getAttribute('width')).toBe('300')
      expect(svg?.getAttribute('height')).toBe('200')
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight
    }
  })

  it('监管看板示例组件经 Chart 渲染(包内示例,未接 /supervise 布局)', () => {
    const { container } = render(<SuperviseChartExample height={200} />)

    expect(container.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
      '监管看板示例:近六月办件量与预警数',
    )
    expect(container.querySelector('svg')).not.toBeNull()
    expect(container.textContent).toContain('预警数')
  })
})
