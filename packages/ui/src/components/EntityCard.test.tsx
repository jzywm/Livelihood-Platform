import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { EntityCard } from './EntityCard'

/**
 * EntityCard 用例(tasks 3.4,spec「实体卡片底座只提供结构槽位」):
 * - 五槽位按传入内容呈现,结构顺序为「头像 + 标题 + 操作区」一行、标签行、副信息;
 * - 任一可选槽位缺省(含标签空数组)时不渲染节点,不留空壳、不占布局;
 * - 底座 MUST NOT 内建业务字段映射与跳转:组件自身不产生链接/按钮,文案全部来自入参;
 * - 整卡点击(tasks 3.5 补丁):点击能力以 `onClick` 回调注入,提供时根节点可点击且键盘可达
 *   (Enter / Space),未提供时根节点不输出任何交互属性。
 */
afterEach(cleanup)

/** 槽位查询:所有槽位统一以 data-slot 暴露,断言不依赖样式类名 */
const slotOf = (root: HTMLElement, slot: string): HTMLElement | null =>
  root.querySelector(`[data-slot="${slot}"]`)

describe('EntityCard(实体卡片底座)', () => {
  it('五个槽位按传入内容呈现,头像/标题/操作区一行、标签行与副信息依次在下', () => {
    render(
      <EntityCard
        testId="entity"
        avatar={<span>头</span>}
        title="民*饭馆"
        tags={[
          <span key="tag-1">明厨亮灶</span>,
          <span key="tag-2">红榜</span>,
        ]}
        meta="近一年无处罚"
        actions={<a href="/shops/m_1">查看</a>}
      />,
    )

    const root = screen.getByTestId('entity')
    expect(root.tagName).toBe('SECTION')

    // 槽位顺序即结构:首行三个槽位,其后标签行、副信息
    expect([...root.querySelectorAll('[data-slot]')].map((node) => node.getAttribute('data-slot'))).toEqual([
      'avatar',
      'title',
      'actions',
      'tags',
      'meta',
    ])
    expect(slotOf(root, 'avatar')?.textContent).toBe('头')
    expect(slotOf(root, 'title')?.textContent).toBe('民*饭馆')
    expect(slotOf(root, 'actions')?.textContent).toBe('查看')
    expect(slotOf(root, 'meta')?.textContent).toBe('近一年无处罚')
  })

  it('可选槽位缺省时不渲染空壳,也不占布局(只留标题槽)', () => {
    const { container } = render(<EntityCard title="某主体" />)

    // testId 缺省即 entity-card,调用方无需传
    const root = screen.getByTestId('entity-card')
    expect(root.children).toHaveLength(1)
    // 首行装配位里只有标题槽:头像与操作区都没有节点
    expect(root.children[0]?.children).toHaveLength(1)
    expect(slotOf(root, 'avatar')).toBeNull()
    expect(slotOf(root, 'actions')).toBeNull()
    expect(slotOf(root, 'tags')).toBeNull()
    expect(slotOf(root, 'meta')).toBeNull()
    // 除标题文字外没有多余文本(无空白占位)
    expect(container.textContent).toBe('某主体')
  })

  it('标签行按传入顺序逐个呈现,空数组等同缺省不渲染标签行', () => {
    render(
      <EntityCard
        title="某主体"
        tags={[
          <span key="tag-a">标签甲</span>,
          <span key="tag-b">标签乙</span>,
        ]}
      />,
    )

    const root = screen.getByTestId('entity-card')
    const tagNodes = [...root.querySelectorAll('[data-slot="tags"] [data-slot-item="tag"]')]
    expect(tagNodes.map((node) => node.textContent)).toEqual(['标签甲', '标签乙'])

    // 空数组不产生空行:既不渲染标签行节点,也不留占位
    cleanup()
    render(<EntityCard title="某主体" tags={[]} />)
    expect(slotOf(screen.getByTestId('entity-card'), 'tags')).toBeNull()
  })

  it('不内建业务字段映射与跳转:不产生链接/按钮,文案全部来自入参', () => {
    const { container } = render(<EntityCard title="某主体" meta="口径说明" />)

    const root = screen.getByTestId('entity-card')
    // 跳转能力只由 actions 注入:底座自身不带任何可跳转/可点击节点
    expect(root.querySelector('a')).toBeNull()
    expect(root.querySelector('button')).toBeNull()
    // 不写死主体类别与业务字段:未传入的「店铺」「供应商」等词不得自动出现
    expect(container.textContent).toBe('某主体口径说明')
    expect(container.textContent).not.toContain('店铺')
    expect(container.textContent).not.toContain('供应商')
    expect(container.textContent).not.toContain('信用分')
  })

  it('提供 onClick 时根节点可点击且键盘可达:点击与 Enter、Space 各触发一次回调', () => {
    let clicks = 0
    render(<EntityCard title="某主体" actions={<a href="/rankings">查看</a>} onClick={() => (clicks += 1)} />)

    const root = screen.getByTestId('entity-card')
    // 可点击的语义与键盘可达性必须一并到位,否则鼠标可用而键盘不可用
    expect(root.getAttribute('data-clickable')).toBe('true')
    expect(root.getAttribute('role')).toBe('button')
    expect(root.getAttribute('tabindex')).toBe('0')

    fireEvent.click(root)
    expect(clicks).toBe(1)
    fireEvent.keyDown(root, { key: 'Enter' })
    expect(clicks).toBe(2)
    fireEvent.keyDown(root, { key: ' ' })
    expect(clicks).toBe(3)
  })

  it('未提供 onClick 时根节点无交互属性:无 role、无 tabIndex、无 data-clickable', () => {
    render(<EntityCard title="某主体" />)

    const root = screen.getByTestId('entity-card')
    // 缺省不可点击:不冒充按钮、不进 Tab 序(例如「不整体跳单一详情」的卡片就取这个形态)
    expect(root.getAttribute('role')).toBeNull()
    expect(root.getAttribute('tabindex')).toBeNull()
    expect(root.getAttribute('data-clickable')).toBeNull()
  })
})