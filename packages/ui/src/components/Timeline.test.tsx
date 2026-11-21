import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { Timeline } from './Timeline'
import type { TimelineNode } from './Timeline'
import { designTokens } from '../tokens/tokens'

afterEach(cleanup)

/** spec 场景 3-5 与 design.md D8 用的四态输入 */
const NODES: TimelineNode[] = [
  { key: 'n1', title: '批号登记', state: 'done', at: '2026-03-01 09:00', detail: '登记完成', operator: '张*', evidence: 'sha256:0a1b' },
  { key: 'n2', title: '入库检测', state: 'current', at: '2026-03-02 10:00', detail: '检测合格' },
  { key: 'n3', title: '冷链温控', state: 'pending' },
  { key: 'n4', title: '终端签收', state: 'missing' },
]

const nodeEls = (root: HTMLElement): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('li[data-state]'))

describe('Timeline(时间轴)', () => {
  it('节点顺序与输入一致,每节点 data-state 与输入相符,区域带可访问名称与 testId', () => {
    render(<Timeline nodes={NODES} label="溯源时间轴" testId="trace-timeline" />)

    const region = screen.getByTestId('trace-timeline')
    expect(region.getAttribute('aria-label')).toBe('溯源时间轴')

    const items = nodeEls(region)
    expect(items.map((item) => item.dataset.state)).toEqual(['done', 'current', 'pending', 'missing'])
    expect(items.map((item) => item.dataset.nodeKey)).toEqual(['n1', 'n2', 'n3', 'n4'])
    expect(items[0].textContent).toContain('批号登记')
    expect(items[3].textContent).toContain('终端签收')
  })

  it('current 全链唯一:传入两个 current 时只保留首个,第二个按 pending 渲染', () => {
    render(
      <Timeline
        nodes={[
          { key: 'a', title: '当前一', state: 'current' },
          { key: 'b', title: '当前二', state: 'current' },
          { key: 'c', title: '已办', state: 'done' },
        ]}
        label="工单时间轴"
      />,
    )

    const items = nodeEls(screen.getByTestId('timeline'))
    expect(items.map((item) => item.dataset.state)).toEqual(['current', 'pending', 'done'])
    expect(items.filter((item) => item.dataset.state === 'current')).toHaveLength(1)
    expect(items[1].textContent).toContain('当前二')
  })

  it('missing 节点不省略:带「缺失/断链」文字 + 图标 + 虚线,且位置保留在输入顺序里', () => {
    render(<Timeline nodes={NODES} label="溯源时间轴" />)

    const items = nodeEls(screen.getByTestId('timeline'))
    expect(items).toHaveLength(NODES.length)

    const missing = items[3]
    expect(missing.textContent).toContain('缺失/断链')
    expect(missing.innerHTML).toContain('dashed')

    const mark = missing.querySelector('[data-missing="true"]') as HTMLElement | null
    expect(mark).not.toBeNull()
    expect((mark as HTMLElement).style.borderStyle).toBe('dashed')
    // 标记含图标(aria-hidden 的字符符号),不只靠颜色(apps/docs/UI设计规范.md:231)
    expect((mark as HTMLElement).querySelector('[aria-hidden="true"]')).not.toBeNull()
  })

  it('degradedNote 非空:区域顶部呈现降级提示且已获取节点仍完整渲染', () => {
    render(<Timeline nodes={NODES} label="溯源时间轴" degradedNote="该链不完整,数据可能不是最新" />)

    const region = screen.getByTestId('timeline')
    expect(region.dataset.degraded).toBe('true')

    const note = region.firstElementChild as HTMLElement
    expect(note.dataset.degraded).toBe('true')
    expect(note.textContent).toContain('该链不完整')
    expect(nodeEls(region)).toHaveLength(NODES.length)
    expect(region.textContent).toContain('批号登记')
  })

  it('未传 degradedNote 时不渲染降级标识', () => {
    render(<Timeline nodes={NODES} label="溯源时间轴" />)

    const region = screen.getByTestId('timeline')
    expect(region.dataset.degraded).toBeUndefined()
    expect(region.querySelector('[data-degraded="true"]')).toBeNull()
  })

  it('全部环节缺失时区域非空白,并给出可读结论', () => {
    render(
      <Timeline
        nodes={[
          { key: 'm1', title: '批号登记', state: 'missing' },
          { key: 'm2', title: '入库检测', state: 'missing' },
        ]}
        label="溯源时间轴"
      />,
    )

    const region = screen.getByTestId('timeline')
    expect((region.textContent ?? '').trim()).not.toBe('')
    expect(region.textContent).toContain('缺失/断链')
    expect(screen.getByTestId('timeline-all-missing').textContent).toContain('全部环节均缺失')
  })

  it('nodes 为空数组时不渲染空白,给出可读说明', () => {
    render(<Timeline nodes={[]} label="空链时间轴" />)

    const region = screen.getByTestId('timeline')
    expect((region.textContent ?? '').trim()).not.toBe('')
    expect(region.textContent).toContain('暂无可展示的环节')
    expect(nodeEls(region)).toHaveLength(0)
  })

  it('at / detail / operator / evidence 四个槽位按传入值呈现', () => {
    render(<Timeline nodes={NODES} label="溯源时间轴" />)

    const first = nodeEls(screen.getByTestId('timeline'))[0]
    expect(first.textContent).toContain('2026-03-01 09:00')
    expect(first.textContent).toContain('登记完成')
    expect(first.textContent).toContain('操作方:张*')
    expect(first.textContent).toContain('存证标识:sha256:0a1b')
  })

  it('缺失标记颜色取自主题令牌:更换令牌即同步变色(组件内无字面色值)', () => {
    render(
      <ConfigProvider theme={{ token: { colorError: designTokens.color.primary } }}>
        <Timeline nodes={[{ key: 'm1', title: '批号登记', state: 'missing' }]} label="溯源时间轴" />
        <span data-testid="token-probe" style={{ borderColor: designTokens.color.primary }} />
      </ConfigProvider>,
    )

    const mark = screen.getByTestId('timeline').querySelector('[data-missing="true"]') as HTMLElement
    const probe = screen.getByTestId('token-probe') as HTMLElement
    expect(probe.style.borderColor).not.toBe('')
    expect(mark.style.borderColor).toBe(probe.style.borderColor)
  })
})
