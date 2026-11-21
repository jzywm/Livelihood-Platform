/**
 * 找好店空态用例(openspec 变更 add-shops-page · 任务 4.1;
 * spec shared-shops-list「空态说明原因并可恢复」,design.md D4 / D8)。
 *
 * 覆盖:
 * - 成因判定四分支与优先级:`keyword` 非空 → 筛选过窄;`keyword` + `category` 同时存在时
 *   仍取筛选过窄;只有 `category` → 品类无商户;只有 `minScore > 0` → 筛选过窄;
 *   三者皆无 → 位置未覆盖;
 * - 三类成因的标题 / 说明逐字为任务 Ruling 给定文案,且说明后追加灰色「也可以问助手帮你找」
 *   (说明性文字,不是按钮);
 * - 动作分级:位置未覆盖**不渲染**「清除筛选条件」;有上一轮快照时才出现「恢复上次筛选」;
 *   三个成因都只跳 `/rankings`(S-04),不跳 S-03 / S-06。
 *
 * 不承担:空态在页面里的挂载与 URL 恢复 → `pages/ShopsPage.test.tsx`。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {
  isEmptyPage,
  resolveEmptyCause,
  resolveShopsEmptySlots,
  type ShopsEmptyCause,
  type ShopsEmptySlotsOptions,
} from './ShopsEmptyState'

afterEach(() => {
  cleanup()
})

/** 无筛选的默认入参:其余筛选项按需覆盖 */
const NO_FILTERS = { keyword: '', category: '', minScore: 0 } as const

describe('resolveEmptyCause · 三类成因与优先级(design D8)', () => {
  it('关键词非空 → 筛选过窄', () => {
    expect(resolveEmptyCause({ ...NO_FILTERS, keyword: '张记' })).toBe('FILTER_TOO_NARROW')
  })

  it('关键词与品类同时存在 → 关键词优先,仍是筛选过窄', () => {
    expect(resolveEmptyCause({ keyword: '张记', category: '餐饮', minScore: 0 })).toBe(
      'FILTER_TOO_NARROW',
    )
  })

  it('只有品类 → 品类无商户', () => {
    expect(resolveEmptyCause({ ...NO_FILTERS, category: '农资' })).toBe('CATEGORY_EMPTY')
  })

  it('只有信用下限 → 筛选过窄', () => {
    expect(resolveEmptyCause({ ...NO_FILTERS, minScore: 85 })).toBe('FILTER_TOO_NARROW')
  })

  it('三者皆无 → 位置未覆盖', () => {
    expect(resolveEmptyCause(NO_FILTERS)).toBe('REGION_UNCOVERED')
  })

  it('纯空白关键词视为未设置,不把「空白」当成筛选过窄', () => {
    expect(resolveEmptyCause({ keyword: '   ', category: '农资', minScore: 0 })).toBe(
      'CATEGORY_EMPTY',
    )
  })
})

describe('isEmptyPage · 页码越界(D10)', () => {
  it('第 1 页永远不算越界(第 1 页为空是真正的空结果,归 D8)', () => {
    expect(isEmptyPage({ page: 1 }, 0, 12)).toBe(false)
    expect(isEmptyPage({ page: 1 }, 13, 12)).toBe(false)
  })

  it('page=2、total=13、pageSize=12 仍在范围内,不算越界', () => {
    expect(isEmptyPage({ page: 2 }, 13, 12)).toBe(false)
  })

  it('页码越过末页即越界:page=3 / page=999 且 total=13', () => {
    expect(isEmptyPage({ page: 3 }, 13, 12)).toBe(true)
    expect(isEmptyPage({ page: 999 }, 13, 12)).toBe(true)
  })

  it('total=0 时任何 page>1 都越界', () => {
    expect(isEmptyPage({ page: 2 }, 0, 12)).toBe(true)
  })

  it('非法页码与非法页量按安全值处理,不抛错也不误判', () => {
    expect(isEmptyPage({ page: 0 }, 13, 12)).toBe(false)
    expect(isEmptyPage({ page: -3 }, 13, 12)).toBe(false)
    expect(isEmptyPage({ page: 2.5 }, 13, 12)).toBe(false)
    // 页量非法时按 1 处理:page=2、total=13 尚未越过末页
    expect(isEmptyPage({ page: 2 }, 13, 0)).toBe(false)
  })
})

/** 渲染三个槽位(标题 / 说明 / 动作),与页面交给 DataStateBoundary 的形态一致 */
function renderSlots(options: Partial<ShopsEmptySlotsOptions> = {}) {
  const onClearFilters = vi.fn()
  const onRestoreLastFilters = vi.fn()
  const onGoToFirstPage = vi.fn()
  const slots = resolveShopsEmptySlots({
    cause: 'FILTER_TOO_NARROW',
    hasLastFilters: false,
    onClearFilters,
    onRestoreLastFilters,
    onGoToFirstPage,
    ...options,
  })

  render(
    <MemoryRouter initialEntries={['/shops']}>
      <h3>{slots.title}</h3>
      <p data-testid="empty-description">{slots.description}</p>
      <div data-testid="empty-action">{slots.action}</div>
    </MemoryRouter>,
  )

  return { onClearFilters, onRestoreLastFilters, onGoToFirstPage }
}

/** 任务 Ruling 逐字给定的三类文案 */
const COPY: Record<ShopsEmptyCause, { title: string; description: string }> = {
  FILTER_TOO_NARROW: {
    title: '没有符合条件的店',
    description: '当前关键词或信用下限把结果收窄到 0 家，可以放宽条件再找',
  },
  CATEGORY_EMPTY: {
    title: '这个品类暂时还没有商户',
    description: '当前区域还没有该品类的入驻商户，换个品类或看看红黑榜',
  },
  REGION_UNCOVERED: {
    title: '你所在区域还没有覆盖',
    description: '当前区域暂未覆盖商户，可以先看红黑榜，或问问助手帮你找',
  },
}

describe('空态文案 · 三类成因逐字一致(tasks 4.1)', () => {
  it.each(Object.entries(COPY) as ReadonlyArray<[ShopsEmptyCause, (typeof COPY)[ShopsEmptyCause]]>)(
    '%s 的标题与说明使用给定文案,并在说明后追加灰色助手提示',
    (cause, copy) => {
      renderSlots({ cause })

      expect(screen.getByRole('heading', { level: 3 }).textContent).toBe(copy.title)
      // 说明 + 提示同处说明槽位:提示是说明性文字,不是按钮
      expect(screen.getByTestId('empty-description').textContent).toBe(
        `${copy.description}也可以问助手帮你找`,
      )
      expect(screen.queryByRole('button', { name: '也可以问助手帮你找' })).toBeNull()
    },
  )
})

describe('空态动作分级(tasks 4.1 / design D8)', () => {
  it('筛选过窄:清除(主)+ 看红黑榜;有快照时才出现恢复上次筛选', () => {
    const { onClearFilters, onRestoreLastFilters } = renderSlots({
      cause: 'FILTER_TOO_NARROW',
      hasLastFilters: true,
    })

    // 主行动只跳内部/清 URL,不误跳未交付页面
    fireEvent.click(screen.getByRole('button', { name: '清除筛选条件' }))
    expect(onClearFilters).toHaveBeenCalledTimes(1)

    const rankings = screen.getByRole('link', { name: '看红黑榜' })
    expect(rankings.getAttribute('href')).toBe('/rankings')

    fireEvent.click(screen.getByRole('button', { name: '恢复上次筛选' }))
    expect(onRestoreLastFilters).toHaveBeenCalledTimes(1)
  })

  it('品类无商户:同样给清除与看红黑榜', () => {
    renderSlots({ cause: 'CATEGORY_EMPTY' })

    expect(screen.getByRole('button', { name: '清除筛选条件' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '看红黑榜' }).getAttribute('href')).toBe('/rankings')
    // 没有快照:恢复按钮不出现
    expect(screen.queryByRole('button', { name: '恢复上次筛选' })).toBeNull()
  })

  it('位置未覆盖:不渲染清除按钮,只有看红黑榜', () => {
    renderSlots({ cause: 'REGION_UNCOVERED' })

    expect(screen.queryByRole('button', { name: '清除筛选条件' })).toBeNull()
    const rankings = screen.getByRole('link', { name: '看红黑榜' })
    expect(rankings.getAttribute('href')).toBe('/rankings')
  })

  it('无上一轮快照时不渲染「恢复上次筛选」', () => {
    renderSlots({ cause: 'FILTER_TOO_NARROW', hasLastFilters: false })
    expect(screen.queryByRole('button', { name: '恢复上次筛选' })).toBeNull()
  })

  it('红黑榜只跳 S-04,动作里不出现 S-03 / S-06 路径', () => {
    const { container } = (() => {
      const view = render(
        <MemoryRouter initialEntries={['/shops']}>
          <div data-testid="actions">
            {
              resolveShopsEmptySlots({
                cause: 'FILTER_TOO_NARROW',
                hasLastFilters: true,
                onClearFilters: () => {},
                onRestoreLastFilters: () => {},
                onGoToFirstPage: () => {},
              }).action
            }
          </div>
        </MemoryRouter>,
      )
      return view
    })()

    const hrefs = Array.from(container.querySelectorAll('a')).map((anchor) =>
      anchor.getAttribute('href'),
    )
    expect(hrefs).toEqual(['/rankings'])
  })
})

describe('页码越界空态(D10)', () => {
  it('标题与说明使用 D10 文案,不追加助手提示', () => {
    renderSlots({ cause: 'PAGE_OUT_OF_RANGE' })

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('这一页没有商户')
    // 成因是页码而非「找不到店」,不套用 D8 的助手提示
    expect(screen.getByTestId('empty-description').textContent).toBe(
      '页码超出范围，回到第 1 页继续找',
    )
  })

  it('只有「回到第 1 页」:不渲染清除筛选,也不给红黑榜 / 恢复入口', () => {
    const { onGoToFirstPage } = renderSlots({ cause: 'PAGE_OUT_OF_RANGE', hasLastFilters: true })

    expect(screen.queryByRole('button', { name: '清除筛选条件' })).toBeNull()
    expect(screen.queryByRole('button', { name: '恢复上次筛选' })).toBeNull()
    expect(screen.queryByRole('link', { name: '看红黑榜' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '回到第 1 页' }))
    expect(onGoToFirstPage).toHaveBeenCalledTimes(1)
  })
})