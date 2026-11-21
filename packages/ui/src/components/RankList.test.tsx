import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { CREDIT_TIER_DICTIONARY, CREDIT_TIER_THRESHOLDS, getCreditTier } from '../../../shared/src/credit'
import { RankList } from './RankList'
import type { RankListItem } from './RankList'

afterEach(cleanup)

/** 条目档位读取:每个条目一个 data-tier,顺序即传入顺序 */
const tiersOf = (testId = 'rank-list'): (string | null)[] =>
  Array.from(screen.getByTestId(testId).querySelectorAll('[data-tier]')).map((node) =>
    node.getAttribute('data-tier'),
  )

describe('RankList(红黑榜,tasks 3.2)', () => {
  it('条目 data-tier 由分数派生:阈值上下边界各落一档(不接受调用方传入档位)', () => {
    const { excellentMin, goodMin } = CREDIT_TIER_THRESHOLDS
    // 当前阈值(85 / 60)下即 84→关注、85→放心、59→风险 三点;数值一律从 shared 取,不在此重写阈值
    const items: RankListItem[] = [
      { key: 'a', name: '甲便利店', score: excellentMin - 1 },
      { key: 'b', name: '乙便利店', score: excellentMin },
      { key: 'c', name: '丙便利店', score: goodMin - 1 },
    ]

    render(<RankList items={items} />)

    // 逐条与 shared 的派生结果比对:阈值改动一处即同步,组件源码无需改动
    expect(tiersOf()).toEqual([
      getCreditTier(excellentMin - 1),
      getCreditTier(excellentMin),
      getCreditTier(goodMin - 1),
    ])
    expect(tiersOf()).toEqual(['good', 'excellent', 'risk'])
    // 榜单位次下标与传入顺序一致
    expect(
      Array.from(screen.getByTestId('rank-list').querySelectorAll('[data-tier]')).map((node) =>
        node.getAttribute('data-rank-index'),
      ),
    ).toEqual(['0', '1', '2'])
  })

  it('分档文字与图标并存,图标对读屏隐藏(语义不只靠颜色)', () => {
    const { excellentMin } = CREDIT_TIER_THRESHOLDS
    render(<RankList items={[{ key: 'a', name: '溢香源', score: excellentMin }]} />)

    const item = screen.getByTestId('rank-list').querySelector('[data-tier]') as HTMLElement
    // 分档文字与分数同时呈现:读屏与肉眼都拿得到结论,不依赖语义色
    expect(item.textContent).toContain(CREDIT_TIER_DICTIONARY.excellent.label)
    expect(item.textContent).toContain(`${excellentMin} 分`)

    const icon = item.querySelector('svg')
    expect(icon).not.toBeNull()
    expect(icon?.getAttribute('aria-hidden')).toBe('true')
    // 图标不构成 img 角色,读屏名称由文字承担
    expect(screen.queryByRole('img')).toBeNull()
    // 未提供 onSelect 时不渲染按钮,不留无动作按钮
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('onSelect 提供时条目可点击,点击回调条目 key', () => {
    const onSelect = vi.fn()
    const items: RankListItem[] = [
      { key: 'shop-1', name: '老王便利店', score: CREDIT_TIER_THRESHOLDS.goodMin, metric: '近一年无处罚' },
    ]

    render(<RankList items={items} onSelect={onSelect} />)

    const button = screen.getByRole('button', { name: /老王便利店/ })
    fireEvent.click(button)

    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith('shop-1')
    // 附加指标一并呈现
    expect(button.textContent).toContain('近一年无处罚')
  })

  it('空列表呈现 emptyText,缺省文案为「暂无榜单数据」', () => {
    const defaultRender = render(<RankList items={[]} />)
    expect(screen.getByTestId('rank-list-empty').textContent).toBe('暂无榜单数据')
    // 空态下不渲染任何条目
    expect(document.querySelectorAll('[data-tier]')).toHaveLength(0)
    defaultRender.unmount()

    render(<RankList items={[]} emptyText="暂无上榜主体" testId="black-list" />)
    expect(screen.getByTestId('black-list-empty').textContent).toBe('暂无上榜主体')
  })
})