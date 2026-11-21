import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ArchiveCard } from './ArchiveCard'
import type { ArchiveSection } from './ArchiveCard'

afterEach(cleanup)

/** 六分区按「UI设计规范:195」覆盖:证照/处罚/抽检/投诉率/好评率/信用分 */
const SECTIONS: ArchiveSection[] = [
  { key: 'licenses', title: '证照', content: '营业执照 1 张' },
  { key: 'penalties', title: '处罚', content: '近一年无处罚' },
  { key: 'inspections', title: '抽检', content: '抽检 3 次' },
  { key: 'complaintRate', title: '投诉率', content: '0.8%' },
  { key: 'positiveRate', title: '好评率', content: '97.2%' },
  { key: 'creditScore', title: '信用分', content: '92 分' },
]

describe('ArchiveCard(档案卡,tasks 2.1)', () => {
  it('六分区按传入顺序同屏呈现:一屏可查且顺序以传入顺序为准', () => {
    // 刻意以非「规范列举顺序」传入,证明组件不排序、不重排
    const shuffled: ArchiveSection[] = [
      SECTIONS[5]!,
      SECTIONS[0]!,
      SECTIONS[3]!,
      SECTIONS[1]!,
      SECTIONS[4]!,
      SECTIONS[2]!,
    ]
    const { container } = render(<ArchiveCard subject="老王便利店" sections={shuffled} />)

    expect(container.querySelectorAll('[data-section]')).toHaveLength(6)
    expect(
      Array.from(container.querySelectorAll('[data-section]')).map((node) =>
        node.getAttribute('data-section'),
      ),
    ).toEqual(['creditScore', 'licenses', 'complaintRate', 'penalties', 'positiveRate', 'inspections'])
    expect(
      Array.from(container.querySelectorAll('[data-section] h3')).map((node) => node.textContent),
    ).toEqual(['信用分', '证照', '投诉率', '处罚', '好评率', '抽检'])
  })

  it('某分区无内容时呈现空态,其余分区结构与位置不变', () => {
    const withHole: ArchiveSection[] = SECTIONS.map((section) =>
      section.key === 'penalties' ? { ...section, content: null } : section,
    )
    const { container } = render(<ArchiveCard subject="老王便利店" sections={withHole} />)

    const hole = container.querySelector('[data-section="penalties"]')
    expect(hole?.querySelector('[data-empty]')?.textContent).toBe('暂无')
    expect(hole?.querySelector('h3')?.textContent).toBe('处罚')
    // 其余 5 个分区仍在原位置:整体键序不变,空分区不删节点、不塌陷
    expect(
      Array.from(container.querySelectorAll('[data-section]')).map((node) =>
        node.getAttribute('data-section'),
      ),
    ).toEqual(['licenses', 'penalties', 'inspections', 'complaintRate', 'positiveRate', 'creditScore'])
    expect(container.querySelectorAll('[data-empty]')).toHaveLength(1)
    expect(container.querySelector('[data-section="licenses"]')?.textContent).toContain('营业执照 1 张')
  })

  it('无 Provider 也能渲染不抛错:不依赖 ConfigProvider 与路由上下文', () => {
    expect(() => render(<ArchiveCard subject="老王便利店" sections={[]} />)).not.toThrow()
    expect(screen.getByTestId('archive-card')).toBeTruthy()
  })

  it('区域可访问名称含主体名:根区域标注为「<主体>档案」', () => {
    render(<ArchiveCard subject="老王便利店" sections={SECTIONS} testId="shop-archive" />)

    expect(screen.getByRole('region', { name: '老王便利店档案' })).toBeTruthy()
    expect(screen.getByTestId('shop-archive').getAttribute('aria-label')).toBe('老王便利店档案')
  })
})