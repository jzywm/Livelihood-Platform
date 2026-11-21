import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { Skeleton } from './Skeleton'
import { designTokens } from '../tokens/tokens'

afterEach(cleanup)

const tableOf = (testId = 'skeleton'): HTMLTableElement =>
  screen.getByTestId(testId).querySelector('table') as HTMLTableElement

describe('Skeleton(骨架屏)', () => {
  it('按 rows × columns 渲染同构表头与占位行', () => {
    render(<Skeleton rows={3} columns={4} testId="shape" />)

    const table = tableOf('shape')
    expect(table.querySelectorAll('thead tr')).toHaveLength(1)
    expect(table.querySelectorAll('thead th')).toHaveLength(4)

    const bodyRows = Array.from(table.querySelectorAll('tbody tr'))
    expect(bodyRows).toHaveLength(3)
    expect(bodyRows.map((row) => row.querySelectorAll('td').length)).toEqual([4, 4, 4])
  })

  it('header=false 时不渲染表头,与无表头内容同构', () => {
    render(<Skeleton rows={2} columns={2} header={false} />)

    const table = tableOf()
    expect(table.querySelectorAll('thead')).toHaveLength(0)
    expect(table.querySelectorAll('tbody tr')).toHaveLength(2)
  })

  it('行数取 0 时不渲染占位行(不越界渲染)', () => {
    render(<Skeleton rows={0} columns={2} />)

    expect(tableOf().querySelectorAll('tbody tr')).toHaveLength(0)
  })

  it('加载态可被读屏播报,占位表格本身对读屏隐藏', () => {
    render(<Skeleton label="数据加载中(骨架屏)" />)

    const status = screen.getByRole('status')
    expect(status.getAttribute('aria-busy')).toBe('true')
    expect(screen.getByText('数据加载中(骨架屏)')).toBeTruthy()
    expect(tableOf().getAttribute('aria-hidden')).toBe('true')
  })

  it('height 可覆盖占位块高度', () => {
    render(<Skeleton rows={1} columns={1} height={40} />)

    const bar = tableOf().querySelector('td span') as HTMLSpanElement
    expect(bar.style.height).toBe('40px')
  })

  it('占位块颜色取自主题令牌:更换令牌即同步变色(组件内无字面色值)', () => {
    render(
      <ConfigProvider theme={{ token: { colorFillSecondary: designTokens.color.primary } }}>
        <Skeleton rows={1} columns={1} />
        <span data-testid="token-probe" style={{ background: designTokens.color.primary }} />
      </ConfigProvider>,
    )

    const bar = tableOf().querySelector('td span') as HTMLSpanElement
    const probe = screen.getByTestId('token-probe') as HTMLSpanElement
    expect(probe.style.background).not.toBe('')
    expect(bar.style.background).toBe(probe.style.background)
  })
})

/**
 * 卡片形态(tasks 5.1-5.4,spec「卡片骨架与卡片内容同构」「尊重减弱动效设置」)。
 * 期望值取原型实测:`apps/docs/原型/找好店-S01-四态原型.html:238-239`(头像 42、文本行 13)、
 * `:467`(首卡文本行 46%/30%)与 `:241`/`:471`(商品占位 56px、宽度撑满),
 * 不在测试里复用组件常量,避免实现写错时断言跟着错。
 */
describe('Skeleton 卡片形态(shape="cards")', () => {
  const originalMatchMedia = window.matchMedia

  // matchMedia 在 jsdom 里可能缺失、且无法表达「命中减弱动效」,用例自行替换,结束即还原
  const stubReducedMotion = (matches: boolean): void => {
    const list = {
      matches,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({ ...list, media: query }),
    })
  }

  const cardsOf = (testId: string): HTMLElement[] =>
    Array.from(screen.getByTestId(testId).querySelectorAll<HTMLElement>('[data-skeleton-card]'))

  afterEach(() => {
    if (originalMatchMedia) {
      window.matchMedia = originalMatchMedia
    } else {
      Reflect.deleteProperty(window, 'matchMedia')
    }
  })

  it('卡片数取 rows,每卡占位块数为 blocks + 1,首块为 42×42 头像且圆角取令牌', () => {
    render(<Skeleton shape="cards" rows={2} blocks={3} testId="cards" />)

    const cards = cardsOf('cards')
    expect(cards).toHaveLength(2)
    // blocks=3 → 1 头像 + 2 文本行 + 1 商品占位 = 4
    expect(cards.map((card) => card.querySelectorAll('[data-skeleton-block]').length)).toEqual([4, 4])

    const avatar = cards[0].querySelector('[data-skeleton-block="avatar"]') as HTMLElement
    expect(avatar.style.width).toBe('42px')
    expect(avatar.style.height).toBe('42px')
    expect(avatar.style.borderRadius).toBe(designTokens.radius.md)

    const lines = Array.from(cards[0].querySelectorAll<HTMLElement>('[data-skeleton-block="text"]'))
    expect(lines).toHaveLength(2)
    expect(lines.map((line) => line.style.height)).toEqual(['13px', '13px'])
    expect(lines.map((line) => line.style.width)).toEqual(['46%', '30%'])
  })

  it('blocks 缺省为 3,height 可覆盖文本行占位块高度', () => {
    render(<Skeleton shape="cards" rows={1} height={20} testId="cards" />)

    const card = cardsOf('cards')[0]
    // 缺省 blocks=3 → 1 头像 + 2 文本行 + 1 商品占位 = 4
    expect(card.querySelectorAll('[data-skeleton-block]')).toHaveLength(4)

    const lines = Array.from(card.querySelectorAll<HTMLElement>('[data-skeleton-block="text"]'))
    expect(lines.map((line) => line.style.height)).toEqual(['20px', '20px'])
  })

  it('每卡末尾补 1 个商品占位块:占位块总数为 blocks + 1,末块高 56px 且宽度撑满', () => {
    render(<Skeleton shape="cards" rows={1} blocks={4} testId="cards-goods" />)
    render(<Skeleton shape="cards" rows={1} blocks={0} testId="cards-goods-empty" />)

    const blocks = Array.from(
      cardsOf('cards-goods')[0].querySelectorAll<HTMLElement>('[data-skeleton-block]'),
    )
    // 语义:头像块 1 + 文本行块 blocks-1 + 商品占位块 1 = blocks + 1
    expect(blocks).toHaveLength(5)
    expect(blocks.filter((block) => block.dataset.skeletonBlock === 'goods')).toHaveLength(1)

    const goods = blocks[blocks.length - 1]
    expect(goods.dataset.skeletonBlock).toBe('goods')
    expect(goods.style.height).toBe('56px')
    expect(goods.style.width).toBe('100%')
    expect(goods.style.borderRadius).toBe(designTokens.radius.md)
    expect(goods.getAttribute('aria-hidden')).toBe('true')

    // blocks=0 时仍有末块商品占位,总数仍为 blocks + 1
    const bare = Array.from(
      cardsOf('cards-goods-empty')[0].querySelectorAll<HTMLElement>('[data-skeleton-block]'),
    )
    expect(bare).toHaveLength(1)
    expect(bare[0].dataset.skeletonBlock).toBe('goods')
  })

  it('命中 prefers-reduced-motion:reduce 时不产生动画', () => {
    stubReducedMotion(true)
    render(<Skeleton shape="cards" rows={1} testId="cards" />)

    const blocks = screen.getByTestId('cards').querySelectorAll<HTMLElement>('[data-skeleton-block]')
    expect(blocks.length).toBe(4)
    blocks.forEach((block) => {
      expect(block.style.animation).toBe('')
      expect(block.style.animationDuration).toBe('')
    })
  })

  it('普通模式下动画时长等于令牌 motion.shimmerDuration', () => {
    stubReducedMotion(false)
    render(<Skeleton shape="cards" rows={1} testId="cards" />)

    const bar = screen.getByTestId('cards').querySelector('[data-skeleton-block="text"]') as HTMLElement
    expect(bar.style.animationDuration).toBe(designTokens.motion.shimmerDuration)
    expect(bar.style.animationName).not.toBe('')
  })

  it('卡片形态同样可被读屏播报,占位块对读屏隐藏', () => {
    render(<Skeleton shape="cards" rows={1} label="数据加载中(卡片骨架)" testId="cards" />)

    const status = screen.getByRole('status')
    expect(status.getAttribute('aria-busy')).toBe('true')
    expect(screen.getByText('数据加载中(卡片骨架)')).toBeTruthy()

    const blocks = Array.from(status.querySelectorAll<HTMLElement>('[data-skeleton-block]'))
    expect(blocks).toHaveLength(4)
    blocks.forEach((block) => {
      expect(block.getAttribute('aria-hidden')).toBe('true')
    })
  })
})
