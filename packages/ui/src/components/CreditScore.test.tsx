import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import type { ReactElement } from 'react'
import { CREDIT_TIER_DICTIONARY, CREDIT_TIER_THRESHOLDS, getCreditTier } from '../../../shared/src/credit'
import { antdTheme, designTokens } from '../tokens/tokens'
import { CreditScore } from './CreditScore'
import type { CreditScoreDimension } from './CreditScore'
import { RankList } from './RankList'

afterEach(cleanup)

/**
 * 色值归一:antd 主题算法产出 token / 渲染样式时把十六进制色值归一化为**全小写**
 * (`#D97706` → `#d97706`),而令牌源文件 tokens.ts 是大写,故取色断言一律按语义色值比较
 * (双侧小写归一),不断言字面拼写;色值不同时仍然失败,断言语义不弱化。
 */
const normalizeColor = (color: string): string => color.toLowerCase()

/** 分档语义色:生产主题(antdTheme)把 AntD 的 colorSuccess/Warning/Error 映射到这三个令牌值(已归一化) */
const SEMANTIC_COLORS = [
  designTokens.color.success,
  designTokens.color.warning,
  designTokens.color.error,
].map(normalizeColor)

/** 生产主题容器:取色断言的期望值来自 tokens.ts 的 antdTheme 映射,故渲染时套同一套令牌 */
const withTheme = (ui: ReactElement) =>
  render(<ConfigProvider theme={antdTheme}>{ui}</ConfigProvider>)

/** 四维构成槽位:履约 / 投诉 / 抽检 / 公示 */
const DIMENSIONS: CreditScoreDimension[] = [
  { key: 'performance', label: '履约', value: '30 / 35' },
  { key: 'complaint', label: '投诉', value: '20 / 25' },
  { key: 'inspection', label: '抽检', value: '25 / 25' },
  { key: 'publicity', label: '公示', value: '10 / 15' },
]

describe('CreditScore(信用分,tasks 3.3)', () => {
  it('showTier 缺省为 true:呈现分档文字与分档图标,根节点带 data-tier', () => {
    const { excellentMin } = CREDIT_TIER_THRESHOLDS
    render(<CreditScore score={excellentMin} />)

    const root = screen.getByTestId('credit-score')
    expect(root.getAttribute('data-tier')).toBe('excellent')
    expect(root.getAttribute('data-tier')).toBe(getCreditTier(excellentMin))
    // 分档文字(取自 shared 字典)
    expect(root.textContent).toContain(CREDIT_TIER_DICTIONARY.excellent.label)
    // 分值本身始终呈现
    expect(root.textContent).toContain(String(excellentMin))

    const tierIcon = root.querySelector('[data-tier-icon]')
    expect(tierIcon).not.toBeNull()
    expect(tierIcon?.getAttribute('data-tier-icon')).toBe('excellent')
    // 图标对读屏隐藏,语义由相邻文字承担
    expect(tierIcon?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('showTier 为 false 时只呈现分数:无分档文字、无分档图标、无 data-tier、无分档语义色', () => {
    const { excellentMin } = CREDIT_TIER_THRESHOLDS
    withTheme(<CreditScore score={excellentMin} showTier={false} />)

    const root = screen.getByTestId('credit-score')
    // 根节点不带档位:外部据此也读不到分档结论
    expect(root.getAttribute('data-tier')).toBeNull()
    // 不呈现分档图标
    expect(root.querySelector('[data-tier-icon]')).toBeNull()
    // 不呈现任何分档结论措辞(放心 / 关注 / 风险)
    for (const entry of Object.values(CREDIT_TIER_DICTIONARY)) {
      expect(root.textContent).not.toContain(entry.label)
    }
    // 仍呈现分数本身
    expect(root.textContent).toContain(String(excellentMin))
    // 环形弧不取分档语义色,改取中性令牌(按语义色值比较,理由见 normalizeColor)
    const arc = root.querySelector('[data-ring-ratio]')
    expect(arc).not.toBeNull()
    expect(SEMANTIC_COLORS).not.toContain(arc?.getAttribute('stroke')?.toLowerCase())
    expect(arc?.getAttribute('stroke')?.toLowerCase()).toBe(normalizeColor(designTokens.color.text))
  })

  it('同一分值下与红黑榜条目给出同一档位(含边界值)', () => {
    const { excellentMin, goodMin } = CREDIT_TIER_THRESHOLDS
    // 边界三点 + 风险档内一点:两个组件对同一分值必须同档
    const scores = [excellentMin - 1, excellentMin, goodMin - 1, 0]

    for (const score of scores) {
      const scoreRender = render(<CreditScore score={score} />)
      const scoreTier = screen.getByTestId('credit-score').getAttribute('data-tier')
      scoreRender.unmount()

      const listRender = render(<RankList items={[{ key: 'k', name: '同一主体', score }]} />)
      const listTier = screen
        .getByTestId('rank-list')
        .querySelector('[data-tier]')
        ?.getAttribute('data-tier')
      listRender.unmount()

      expect(scoreTier).toBe(getCreditTier(score))
      expect(listTier).toBe(scoreTier)
    }
  })

  it('dimensions 呈现四维构成槽位,缺省时不渲染该区域', () => {
    const { container } = render(
      <CreditScore score={CREDIT_TIER_THRESHOLDS.excellentMin} dimensions={DIMENSIONS} />,
    )

    const slots = Array.from(container.querySelectorAll('[data-dimension]'))
    expect(slots.map((node) => node.getAttribute('data-dimension'))).toEqual([
      'performance',
      'complaint',
      'inspection',
      'publicity',
    ])
    expect(slots.map((node) => node.querySelector('dt')?.textContent)).toEqual([
      '履约',
      '投诉',
      '抽检',
      '公示',
    ])
    expect(slots.map((node) => node.querySelector('dd')?.textContent)).toEqual([
      '30 / 35',
      '20 / 25',
      '25 / 25',
      '10 / 15',
    ])
    cleanup()

    const bare = render(<CreditScore score={CREDIT_TIER_THRESHOLDS.excellentMin} />)
    expect(bare.container.querySelectorAll('[data-dimension]')).toHaveLength(0)
    expect(bare.container.querySelector('dl')).toBeNull()
  })

  it('无路由与角色上下文也能直接渲染,不读权限、不抛错', () => {
    // 不套 ConfigProvider / Router / 权限容器:组件自行按主题默认令牌渲染
    expect(() => render(<CreditScore score={CREDIT_TIER_THRESHOLDS.goodMin} />)).not.toThrow()
    expect(screen.getByTestId('credit-score')).not.toBeNull()
    // 尺寸档暴露在 data-size 上,缺省 md
    expect(screen.getByTestId('credit-score').getAttribute('data-size')).toBe('md')
  })

  it('分值跨档时分数、分档文字与语义色同步更新', () => {
    const { excellentMin } = CREDIT_TIER_THRESHOLDS
    const { container, rerender } = withTheme(<CreditScore score={excellentMin - 1} />)

    const rootOf = (): HTMLElement => screen.getByTestId('credit-score')
    const arcStrokeOf = (): string | null =>
      container.querySelector('[data-ring-ratio]')?.getAttribute('stroke') ?? null

    // 关注档
    expect(rootOf().getAttribute('data-tier')).toBe('good')
    expect(rootOf().textContent).toContain(CREDIT_TIER_DICTIONARY.good.label)
    expect(rootOf().textContent).toContain(String(excellentMin - 1))
    // 按语义色值比较(双侧小写归一):antd 把十六进制归一化为小写,色值不同时仍然失败
    expect(arcStrokeOf()?.toLowerCase()).toBe(normalizeColor(designTokens.color.warning))

    // 跨到放心档:分数、文字、语义色三者同步
    rerender(
      <ConfigProvider theme={antdTheme}>
        <CreditScore score={excellentMin} />
      </ConfigProvider>,
    )
    expect(rootOf().getAttribute('data-tier')).toBe('excellent')
    expect(rootOf().textContent).toContain(CREDIT_TIER_DICTIONARY.excellent.label)
    expect(rootOf().textContent).not.toContain(CREDIT_TIER_DICTIONARY.good.label)
    expect(rootOf().textContent).toContain(String(excellentMin))
    // 同上:按语义色值比较,断言的是「跨档后弧色换成成功档」而非字面大小写
    expect(arcStrokeOf()?.toLowerCase()).toBe(normalizeColor(designTokens.color.success))
  })
})