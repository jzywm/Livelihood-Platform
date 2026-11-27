/**
 * G-03 首页版式与标题层级用例(openspec 变更 add-frontend-home-first-screen · 任务 3.1 / 3.2)。
 *
 * 覆盖:
 * - 任务 3.1 版式:版心(最大宽度 + 居中 + 左右留白)由 `PageLayout` 容器提供,页面不自持
 *   宽度常量;区块节奏(分区之间 / 标题与内容)的取值来源为令牌;
 * - 任务 3.2 标题层级:h1(城市标题)之后是 h2(分区),卡内 h3 再下一档,逐级不跳档
 *   (spec frontend-visual-baseline「区块标题可辨识」Scenario);
 * - 区块标题样式来源:三个 h2 的字号 / 行高 / 字重逐一对齐令牌与规范 H2 档(18 / 26 · 600),
 *   证明标题样式只来自 `@minsheng/ui` 的 `SectionTitle`,页面不可能再自写一份
 *   (spec「页面 MUST NOT … 重复实现区块标题样式」);
 * - 结构契约:五分区 region 与卡片 data-testid 逐字未变(与 router.test.tsx 同口径);
 * - 交付面收缩(trim-pc-to-delivered-scope 任务 1.3):今日提醒整块、放心供应商卡、优质小店卡
 *   均挂在开关 `PC_CONSUMER_OFFSCOPE_ENTRIES` 之后,关闭态三卡网格 `home-ranking-grid` 不再渲染,
 *   「优质小店榜单」分区只剩红黑榜一卡(分区标题不变)。
 *
 * 不承担的范围(各自用例已覆盖,不在此重复):
 * - 六分区的取数四态与卡片内容 → features/home/*.test.tsx;
 * - `/acc/me` 的回填 → features/home/useAccountProfile.test.tsx(此处静态替身,避免依赖网关);
 * - 路由守卫与登录跳转 → routes/router.test.tsx。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { designTokens } from '@minsheng/ui'
import { createQueryClient } from '../query/client'
import { HomePage } from './HomePage'

// 版式用例不承担取数断言:ACC-09 的 `/acc/me` 由 useAccountProfile.test.tsx 覆盖,
// 这里替成静态加载态(页面只调用一次、不消费返回值),让用例与后端是否存在无关
vi.mock('../features/home/useAccountProfile', () => ({
  useAccountProfile: () => ({
    state: { status: 'loading' },
    retry: () => {},
    account: null,
    identity: { role: null, roles: [], primaryRole: null },
  }),
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** 首页模块经 useApiQuery 取数:测试侧补独立查询客户端(与 router.test 同口径,关闭重试) */
function renderHomePage() {
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={['/']}>
        <HomePage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** 五分区地标(线框 G-03 去掉已下线的「今日提醒」,与 router.test.tsx 的 region 断言逐字一致) */
const SECTION_LABELS = ['城市标题', '页内搜索', '快捷入口', '优质小店榜单', '今日推荐商品'] as const

/** 有独立区块标题的分区(任务 3.2):「页内搜索」改用 role="search" 等效标识,理由见页面注释 */
const TITLED_SECTION_LABELS = ['快捷入口', '优质小店榜单'] as const

describe('首页版式 · 版心与区块节奏(tasks 3.1)', () => {
  it('版心由 PageLayout 容器提供:1200 + 居中 + 左右留白,页面区不自持宽度', () => {
    renderHomePage()

    const page = screen.getByRole('region', { name: '城市标题' })

    // 页面内不再自持版心:最大宽度 / 居中 / 留白一律交给容器,页面 section 不设这些属性
    // (spec Scenario「页面内不再出现版心常量」)。注意:本条只是「页面没写宽度」的弱断言
    // (页面本就没设过这些属性,单独看接近真空),真正的证明是下面版心落在容器根节点上的硬断言。
    expect(page.style.maxWidth).toBe('')
    expect(page.style.margin).toBe('')
    expect(page.style.paddingLeft).toBe('')

    // 版心由 `@minsheng/ui` 的 PageLayout 承载:wide 档 1200 + 自动外边距居中 + 留白取令牌
    const layout = screen.getByTestId('home-page-container')
    expect(layout.style.maxWidth).toBe('1200px')
    expect(layout.style.marginInline).toBe('auto')
    expect(layout.style.paddingLeft).toBe(designTokens.space['4'])
    expect(layout.style.paddingRight).toBe(designTokens.space['4'])

    // 硬断言:承载 1200 版心的容器确实落在「城市标题」这个地标内部(结构是 section 包
    // PageLayout,不是反过来)—— 版心只能由容器提供、且仍在该 region 内,这正是既有六分区
    // region 断言能继续成立的原因
    expect(page.contains(layout)).toBe(true)
  })

  it('区块节奏:分区之间取 space[8],分区内标题与内容之间取 space[4]', () => {
    renderHomePage()

    // 分区之间的唯一间距来源:内容容器的纵向 gap
    expect(screen.getByTestId('home-page-content').style.gap).toBe(designTokens.space['8'])

    // 各分区内部(标题 → 内容)同样走令牌,不再出现 padding: 16 这类散落魔数
    for (const label of ['页内搜索', '快捷入口', '优质小店榜单']) {
      expect(screen.getByRole('region', { name: label }).style.gap).toBe(designTokens.space['4'])
    }

    // 任务 1.3:三卡网格容器关闭态不渲染,榜单区改单卡——红黑榜卡直接落进分区节奏里
    expect(screen.queryByTestId('home-ranking-grid')).toBeNull()
    expect(screen.getByTestId('home-redblack')).toBeTruthy()
  })
})

describe('首页版式 · 区块标题层级(tasks 3.2)', () => {
  it('城市标题是 h1,三个功能分区各有 h2,标题文本与分区语义一致', () => {
    renderHomePage()

    // 城市标题由 PageLayout 页头 h1 呈现,文本逐字未变(router.test / App.test 的 heading 断言)
    expect(screen.getByRole('heading', { level: 1, name: '石家庄 · 民生甄选' })).toBeTruthy()

    const sectionTitles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(sectionTitles).toEqual(['快捷入口', '优质小店榜单', '今日推荐商品'])

    // 有标题的分区,其 h2 就落在该分区地标内(标题与区块一一对应)
    for (const label of TITLED_SECTION_LABELS) {
      const region = screen.getByRole('region', { name: label })
      expect(region.querySelector('h2')?.textContent).toBe(label)
    }
  })

  it('区块标题样式只来自令牌:三个 h2 均为 18 / 26 · 600,页面不可能再自写一份', () => {
    renderHomePage()

    const sectionTitles = screen.getAllByRole('heading', { level: 2 })
    // 三个 h2 一个不少(文本序列由上一用例断言,本用例只判样式来源)
    expect(sectionTitles).toHaveLength(3)

    for (const title of sectionTitles) {
      const style = window.getComputedStyle(title)

      // 字号 / 行高 / 字重三项逐一对齐令牌与规范 H2 档(UI设计规范.md:137「H2 18 / 26 · 600」)。
      // 这三项只能由 `@minsheng/ui` 的 SectionTitle 提供:页面一旦自己写一份标题样式(哪怕是
      // 少写 lineHeight 让 h2 落浏览器默认行高),这里就会失败。
      expect(style.fontSize).toBe(designTokens.fontSize.xl)
      expect(style.fontSize).toBe('18px')
      expect(style.lineHeight).toBe(designTokens.lineHeight.h2)
      expect(style.lineHeight).toBe('26px')
      expect(style.fontWeight).toBe('600')

      // 标题仍是块级标题语义,不因改走组件而丢 h2 / 可访问名称
      expect(title.tagName).toBe('H2')
      expect(title.textContent).not.toBe('')
    }
  })

  it('h1 → h2 → h3 逐级不跳档(spec:区块标题可辨识)', async () => {
    renderHomePage()

    // 卡内 h3 属异步内容:等红黑榜卡出现后再判定整页层级序列,
    // 否则只看到 h1/h2 的初始态,判定不到「h2 之后是 h3」这一档
    // (任务 1.3 起榜单区只剩红黑榜一卡,故等待锚点由优质小店卡改为红黑榜卡)
    await screen.findByTestId('home-redblack-card', undefined, { timeout: 15_000 })

    const levels = screen
      .getAllByRole('heading')
      .map((heading) => Number(heading.tagName.slice(1)))

    // 首个标题是城市标题 h1
    expect(levels[0]).toBe(1)
    // 相邻两级最多降一档:不允许 h1 之后直接出现 h3
    for (let index = 1; index < levels.length; index += 1) {
      expect(levels[index] - levels[index - 1]).toBeLessThanOrEqual(1)
    }
    // 卡内 h3 确实存在:证明层级是 h1 → h2 → h3,而不是把分区标题写成 h3 跳过 h2
    expect(levels).toContain(3)
  }, 20_000)
})

describe('首页版式 · 结构契约原样保住(tasks 3.1 / 3.2 · 1.3)', () => {
  it('五分区地标与红黑榜卡的 data-testid 逐字未变', () => {
    renderHomePage()

    for (const label of SECTION_LABELS) {
      expect(screen.getByRole('region', { name: label })).toBeTruthy()
    }

    // 任务 1.3:榜单区只剩红黑榜一卡,推荐流原样;分区标题「优质小店榜单」未改文案
    expect(screen.getByTestId('home-redblack')).toBeTruthy()
    expect(screen.getByTestId('recommended-products')).toBeTruthy()
    expect(screen.getByRole('region', { name: '优质小店榜单' }).textContent).toContain('优质小店榜单')
  })
})

describe('首页数据区收缩(任务 1.3:三项下线挂在开关之后)', () => {
  it('关闭态不渲染「今日提醒」分区、三卡网格与两张已裁卡', () => {
    renderHomePage()

    // 今日提醒:TICKET 域已裁,连分区地标一起不渲染(不留空壳占位)
    expect(screen.queryByRole('region', { name: '今日提醒' })).toBeNull()
    // 三卡网格容器与另两张卡都不进 DOM
    expect(screen.queryByTestId('home-ranking-grid')).toBeNull()
    expect(screen.queryByTestId('home-trusted-suppliers')).toBeNull()
    expect(screen.queryByTestId('home-recommended-shops')).toBeNull()
    // 榜单区仍有内容:红黑榜一卡(CRED-14,数据真实)
    expect(screen.getByTestId('home-redblack')).toBeTruthy()
  })

  it('红黑榜卡是榜单分区里唯一的卡(单卡布局,不再套网格)', () => {
    renderHomePage()

    const ranking = screen.getByRole('region', { name: '优质小店榜单' })
    expect(ranking.querySelector('[data-testid="home-redblack"]')).toBeTruthy()
    // 两张下线卡在整页范围内都不存在,分区内自然也不存在
    expect(ranking.querySelector('[data-testid="home-trusted-suppliers"]')).toBeNull()
    expect(ranking.querySelector('[data-testid="home-recommended-shops"]')).toBeNull()
    // 单卡直接落进分区纵向排布:分区自身的 gap 令牌仍生效,网格容器不存在
    expect(ranking.style.gap).toBe(designTokens.space['4'])
  })
})