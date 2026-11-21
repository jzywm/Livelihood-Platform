import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { designTokens } from '../tokens/tokens'
import { PageLayout, SectionTitle } from './PageLayout'

afterEach(cleanup)

/**
 * tasks 3.1 的四条验证口径:wide / narrow 两档版心、h1 标题可达、区块间距取令牌、
 * 不改子节点 aria-label;另补 spec「页面版式由统一容器提供」两个 Scenario 的覆盖点。
 */
describe('PageLayout(纯页面版式容器,tasks 3.1)', () => {
  it('wide 版心:最大宽度 1200、自动外边距居中、左右留白取间距令牌(缺省档位)', () => {
    render(
      <PageLayout title="价格公示">
        <section aria-label="价目表">
          <SectionTitle>今日价目</SectionTitle>
        </section>
      </PageLayout>,
    )

    const root = screen.getByTestId('page-layout')
    // 缺省即 wide:页面不传 width 也不会退化成窄版心
    expect(root.getAttribute('data-width')).toBe('wide')
    expect(root.style.maxWidth).toBe('1200px')
    // 居中只用自动外边距,不写死左右像素
    expect(root.style.marginInline).toBe('auto')
    // 两侧留白取令牌 space['4'](16px),不是页面自写的裸数值
    expect(root.style.paddingLeft).toBe(designTokens.space['4'])
    expect(root.style.paddingRight).toBe(designTokens.space['4'])
  })

  it('narrow 版心:表单页 440,同样居中并保留令牌留白', () => {
    render(
      <PageLayout title="新增用工登记" width="narrow">
        <section aria-label="表单区">
          <SectionTitle>基本信息</SectionTitle>
        </section>
      </PageLayout>,
    )

    const root = screen.getByTestId('page-layout')
    expect(root.getAttribute('data-width')).toBe('narrow')
    expect(root.style.maxWidth).toBe('440px')
    expect(root.style.marginInline).toBe('auto')
    expect(root.style.paddingLeft).toBe(designTokens.space['4'])
    expect(root.style.paddingRight).toBe(designTokens.space['4'])
  })

  it('版心 maxWidth 是外宽:两档都按 border-box 计入左右留白', () => {
    const { unmount } = render(
      <PageLayout title="列表页">
        <p>列表</p>
      </PageLayout>,
    )
    const wide = screen.getByTestId('page-layout')
    // border-box:1200 是含左右 padding 的外宽,不是内容宽(否则会涨到 1232)
    expect(wide.style.boxSizing).toBe('border-box')
    expect(wide.style.maxWidth).toBe('1200px')
    unmount()

    render(
      <PageLayout title="表单页" width="narrow">
        <p>表单</p>
      </PageLayout>,
    )
    const narrow = screen.getByTestId('page-layout')
    expect(narrow.style.boxSizing).toBe('border-box')
    expect(narrow.style.maxWidth).toBe('440px')
  })

  it('h1 标题可达:title 渲染为唯一一级标题,字号/字重/行高取 H1 档(20/28·600)', () => {
    render(
      <PageLayout title="店铺档案">
        <section aria-label="证照信息">
          <SectionTitle>证照信息</SectionTitle>
        </section>
      </PageLayout>,
    )

    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    const h1 = headings[0] as HTMLElement
    expect(h1.textContent).toBe('店铺档案')
    expect(h1.style.fontSize).toBe(designTokens.fontSize['2xl'])
    expect(h1.style.fontWeight).toBe('600')
    // 行高与字号成对取令牌:H1 20/28(UI设计规范.md:136)
    expect(h1.style.lineHeight).toBe(designTokens.lineHeight.h1)
  })

  it('区块间距取令牌:内容区纵向间隔为 space["8"](32px)', () => {
    render(
      <PageLayout title="溯源查询">
        <section aria-label="批次">
          <SectionTitle>批次</SectionTitle>
        </section>
        <section aria-label="温控">
          <SectionTitle>温控</SectionTitle>
        </section>
      </PageLayout>,
    )

    const content = screen.getByTestId('page-layout-content')
    expect(designTokens.space['8']).toBe('32px')
    expect(content.style.gap).toBe(designTokens.space['8'])
    expect(content.style.flexDirection).toBe('column')
    // 页头与首个区块之间也是同一节奏,竖轴上只有一个间距来源
    expect(screen.getByTestId('page-layout').style.gap).toBe(designTokens.space['8'])
  })

  it('SectionTitle 提供 h2 区块标题层级:18/26·600,不额外覆盖 aria 语义', () => {
    render(
      <PageLayout title="用工发薪">
        <section aria-label="发薪批次">
          <SectionTitle>发薪批次</SectionTitle>
        </section>
      </PageLayout>,
    )

    const h2 = screen.getByRole('heading', { level: 2, name: '发薪批次' }) as HTMLElement
    expect(h2.tagName).toBe('H2')
    expect(h2.style.fontSize).toBe(designTokens.fontSize.xl)
    expect(h2.style.fontWeight).toBe('600')
    // 行高与字号成对取令牌:H2 18/26(UI设计规范.md:137)
    expect(h2.style.lineHeight).toBe(designTokens.lineHeight.h2)
    // 不覆盖 aria 语义:不加 aria-label / aria-labelledby / role
    expect(h2.hasAttribute('aria-label')).toBe(false)
    expect(h2.hasAttribute('aria-labelledby')).toBe(false)
    expect(h2.hasAttribute('role')).toBe(false)
  })

  it('不改子节点可访问属性:aria-label / aria-labelledby / data-testid 原样保留', () => {
    render(
      <PageLayout title="店铺档案">
        <section aria-label="证照信息" aria-labelledby="licence-heading" data-testid="licence-block">
          <span id="licence-heading">证照</span>
        </section>
        <section aria-label="处罚记录" data-testid="penalty-block">
          <SectionTitle>处罚记录</SectionTitle>
        </section>
      </PageLayout>,
    )

    const licence = screen.getByTestId('licence-block')
    expect(licence.getAttribute('aria-label')).toBe('证照信息')
    expect(licence.getAttribute('aria-labelledby')).toBe('licence-heading')
    expect(licence.tagName).toBe('SECTION')

    const penalty = screen.getByTestId('penalty-block')
    expect(penalty.getAttribute('aria-label')).toBe('处罚记录')

    // 根节点不自带 aria-label,不抢子节点的地标名称
    const root = screen.getByTestId('page-layout')
    expect(root.hasAttribute('aria-label')).toBe(false)
    expect(root.hasAttribute('aria-labelledby')).toBe(false)
  })

  it('版心由容器统一提供:窄幅页面用 width 档位表达,页面内无需自定义宽度(两档之外没有第三档)', () => {
    const { unmount } = render(
      <PageLayout title="窄页" width="narrow">
        <p>表单</p>
      </PageLayout>,
    )
    expect(screen.getByTestId('page-layout').style.maxWidth).toBe('440px')
    unmount()

    render(
      <PageLayout title="宽页">
        <p>列表</p>
      </PageLayout>,
    )
    expect(screen.getByTestId('page-layout').style.maxWidth).toBe('1200px')
  })
})