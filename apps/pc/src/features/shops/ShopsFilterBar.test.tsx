/**
 * 找好店筛选条的用例(openspec 变更 add-shops-page · tasks 2.1 / 2.2)。
 *
 * 覆盖:
 * - 三个控件按契约形态生成:`keyword` 为文本,`category` 为枚举下拉(「全部」+ 七个字典项,
 *   值 / 文案由页面取自 shared 码表,断言侧按契约写字面量,不从码表派生期望值),
 *   信用下限为「全部 + shared 两条档位下界」三档下拉,
 *   选项文案由 `CREDIT_TIER_THRESHOLDS` 派生;
 * - 信用下限收到预设三档之外的合法数字(如手改 `?minScore=70`)时追加临时选项「70 分及以上」
 *   并保持选中,值按原数字下发、不吸附档位;
 * - 变更回调的形态:关键词 / 品类回传字符串(品类为所选枚举值)、信用下限回传数字;
 * - 与地址栏联动(任务 2.1 的验收):改任一项后地址栏出现对应参数、页码回到 1;
 * - `disabled` 经原生 fieldset 传导到每个控件(`:disabled` 命中),且禁用期间不触发回调。
 *
 * 不承担:取数参数映射(数据层用例)、清除筛选后的恢复(hook 用例)。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { CREDIT_TIER_THRESHOLDS } from '@minsheng/shared'
import { ShopsFilterBar } from './ShopsFilterBar'
import type { ShopsFilterBarProps } from './ShopsFilterBar'
import { useShopsQueryParams } from './useShopsQueryParams'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** 默认三项均为「未设置」,并按需覆盖 */
const EMPTY_VALUE: ShopsFilterBarProps['value'] = {
  keyword: '',
  category: '',
  minScore: 0,
}

function renderBar(overrides: Partial<ShopsFilterBarProps['value']> = {}) {
  const onChange = vi.fn()
  const view = render(<ShopsFilterBar value={{ ...EMPTY_VALUE, ...overrides }} onChange={onChange} />)
  return { ...view, onChange }
}

describe('筛选条控件(tasks 2.1)', () => {
  it('关键词是文本框,品类与信用下限是下拉,选项标签与值固定', () => {
    const { container } = renderBar()

    const keyword = screen.getByLabelText('关键词')
    expect(keyword.tagName).toBe('INPUT')
    expect((keyword as HTMLInputElement).type).toBe('text')

    // 品类必须是枚举下拉:自由文本 + 服务端等值匹配会造出「输入餐 → 假空态」(BUG-02)
    const category = screen.getByLabelText('品类')
    expect(category.tagName).toBe('SELECT')
    expect(screen.getByRole('combobox', { name: '品类' })).toBe(category)
    // 选项 = 「全部」+ 七个字典项。期望值在本用例内硬编码(顺序 / 条数 / 文案全是字面量),
    // 不从 `@minsheng/shared` 的品类码表派生:
    // 实现本来就是由同一份码表派生下拉项的,断言再从码表派生就成「拿字典验字典」——
    // 字典增删、换序时实现与断言一起漂移,用例永远绿,锁不住 design D1 的七项与顺序。
    // 写成字面量后,字典一改,这条 toEqual 立刻变红,由人来判定是「契约变更」还是「回归」。
    expect(
      Array.from((category as HTMLSelectElement).options).map((option) => [
        option.value,
        option.textContent,
      ]),
    ).toEqual([
      ['', '全部'],
      ['农资', '农资'],
      ['生鲜', '生鲜'],
      ['粮油', '粮油'],
      ['餐饮', '餐饮'],
      ['家政', '家政'],
      ['维修', '维修'],
      ['零售', '零售'],
    ])
    expect(container.querySelector('[data-filter-key="category"]')?.tagName).toBe('SELECT')

    const select = screen.getByLabelText('信用下限') as HTMLSelectElement
    expect(select.tagName).toBe('SELECT')
    // 期望值从 shared 派生:阈值改动后文案必须跟着变,而不是页面里另留一份 60 / 85
    const { goodMin, excellentMin } = CREDIT_TIER_THRESHOLDS
    expect(Array.from(select.options).map((option) => [option.value, option.textContent])).toEqual([
      ['0', '全部'],
      [String(goodMin), `${goodMin} 分及以上`],
      [String(excellentMin), `${excellentMin} 分及以上`],
    ])
  })

  it('受控值按传入的筛选项呈现', () => {
    renderBar({ keyword: '餐饮', category: '生鲜', minScore: 85 })

    expect((screen.getByLabelText('关键词') as HTMLInputElement).value).toBe('餐饮')
    // 选中值回显:值与被选中的选项文案都跟随受控值,不是控件自持状态
    const category = screen.getByLabelText('品类') as HTMLSelectElement
    expect(category.value).toBe('生鲜')
    expect(category.selectedOptions[0]?.textContent).toBe('生鲜')
    expect((screen.getByLabelText('信用下限') as HTMLSelectElement).value).toBe('85')
  })

  it('minScore 不属于预设三档时追加临时选项,选中态可见且值不吸附', () => {
    const { onChange } = renderBar({ minScore: 70 })
    const select = screen.getByLabelText('信用下限') as HTMLSelectElement
    const { goodMin, excellentMin } = CREDIT_TIER_THRESHOLDS

    // 契约允许 0~100 任意数字:预设三档之后追加一个临时选项,不插进预设里打乱档位顺序
    expect(Array.from(select.options).map((option) => [option.value, option.textContent])).toEqual([
      ['0', '全部'],
      [String(goodMin), `${goodMin} 分及以上`],
      [String(excellentMin), `${excellentMin} 分及以上`],
      ['70', '70 分及以上'],
    ])
    // 临时选项就是当前选中项:控件不再空白(空白正是本用例要挡住的回归)
    expect(select.value).toBe('70')
    expect(select.selectedOptions[0]?.textContent).toBe('70 分及以上')

    // 不吸附档位:改选其它档位时才回传该档位值,70 本身不被改写成 60 / 85
    fireEvent.change(select, { target: { value: String(goodMin) } })
    expect(onChange).toHaveBeenLastCalledWith('minScore', goodMin)
  })

  it('预设档位不追加临时选项,选项数量保持三档', () => {
    const { goodMin, excellentMin } = CREDIT_TIER_THRESHOLDS
    for (const preset of [0, goodMin, excellentMin]) {
      const view = renderBar({ minScore: preset })
      expect((screen.getByLabelText('信用下限') as HTMLSelectElement).options).toHaveLength(3)
      view.unmount()
    }
  })

  it('关键词回传字符串,品类回传所选值,信用下限回传数字', () => {
    const { onChange } = renderBar()

    fireEvent.change(screen.getByLabelText('关键词'), { target: { value: '餐饮' } })
    expect(onChange).toHaveBeenLastCalledWith('keyword', '餐饮')

    // 品类只能选到字典项:change 事件带的是选项值,而不是逐字符输入
    fireEvent.change(screen.getByLabelText('品类'), { target: { value: '生鲜' } })
    expect(onChange).toHaveBeenLastCalledWith('category', '生鲜')

    fireEvent.change(screen.getByLabelText('信用下限'), { target: { value: '85' } })
    expect(onChange).toHaveBeenLastCalledWith('minScore', 85)
    // 数字而非字符串:下游 `minScore` 是 0~100 的数字参数
    const calls = onChange.mock.calls
    expect(typeof calls[calls.length - 1]?.[1]).toBe('number')
  })

  it('disabled 让每个控件真的不可用,且禁用期间输入不触发 onChange', () => {
    const onChange = vi.fn()
    render(<ShopsFilterBar value={EMPTY_VALUE} onChange={onChange} disabled />)

    // fieldset 是禁用语义的载体,但断言不能停在它上面:要证明内部控件真的不可交互
    const fieldset = document.querySelector('fieldset')
    expect(fieldset?.disabled).toBe(true)

    const keyword = screen.getByLabelText('关键词') as HTMLInputElement
    const category = screen.getByLabelText('品类') as HTMLSelectElement
    const select = screen.getByLabelText('信用下限') as HTMLSelectElement
    // 原生 :disabled 会沿 fieldset 继承,等价于浏览器里控件不可用
    for (const control of [keyword, category, select]) {
      expect(control.matches(':disabled')).toBe(true)
    }

    // 禁用期间即使收到 change 事件也不得写回上层(避免绕过禁用态改地址栏)
    fireEvent.change(keyword, { target: { value: '餐饮' } })
    fireEvent.change(category, { target: { value: '生鲜' } })
    fireEvent.change(select, { target: { value: String(CREDIT_TIER_THRESHOLDS.goodMin) } })
    expect(onChange).not.toHaveBeenCalled()
  })
})

/** 把筛选条接到真实的 URL 参数 hook 上,验证「控件 → 地址栏」这条链 */
function FilterHarness() {
  const state = useShopsQueryParams()
  return <ShopsFilterBar value={state.params} onChange={state.setFilter} />
}

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location-search">{location.search}</output>
}

function renderWithUrl(initialEntry: string) {
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <FilterHarness />
      <LocationProbe />
    </MemoryRouter>,
  )
}

/** 读回地址栏参数(不解码中文与编码的差异) */
function currentSearch(): URLSearchParams {
  return new URLSearchParams(screen.getByTestId('location-search').textContent ?? '')
}

describe('筛选条与地址栏同步(tasks 2.1 验收)', () => {
  it('改前在第 2 页,改关键词后地址栏出现 keyword 且页码回到 1', () => {
    renderWithUrl('/shops?page=2')
    expect(currentSearch().get('page')).toBe('2')

    fireEvent.change(screen.getByLabelText('关键词'), { target: { value: '餐饮' } })

    expect(currentSearch().get('keyword')).toBe('餐饮')
    expect(currentSearch().get('page')).toBeNull()
  })

  it('改前在第 2 页,改品类后地址栏出现 category 且页码回到 1', () => {
    renderWithUrl('/shops?page=2')
    expect(currentSearch().get('page')).toBe('2')

    fireEvent.change(screen.getByLabelText('品类'), { target: { value: '餐饮' } })

    expect(currentSearch().get('category')).toBe('餐饮')
    expect(currentSearch().get('page')).toBeNull()
  })

  it('改前在第 2 页,改信用下限后地址栏出现 minScore 且页码回到 1', () => {
    renderWithUrl('/shops?page=2')
    expect(currentSearch().get('page')).toBe('2')

    fireEvent.change(screen.getByLabelText('信用下限'), { target: { value: '60' } })

    expect(currentSearch().get('minScore')).toBe('60')
    expect(currentSearch().get('page')).toBeNull()
  })

  it('带筛选直达时控件呈现地址栏的值', () => {
    renderWithUrl('/shops?keyword=餐饮&category=生鲜&minScore=85&page=2')

    expect((screen.getByLabelText('关键词') as HTMLInputElement).value).toBe('餐饮')
    expect((screen.getByLabelText('品类') as HTMLSelectElement).value).toBe('生鲜')
    expect((screen.getByLabelText('信用下限') as HTMLSelectElement).value).toBe('85')
  })

  it('minScore=70 直达:临时选项显示为选中项,改选后回到预设三档之一', () => {
    renderWithUrl('/shops?minScore=70')
    const select = screen.getByLabelText('信用下限') as HTMLSelectElement
    const goodMin = CREDIT_TIER_THRESHOLDS.goodMin

    // 手改地址栏的任意数字也要看得见选中态,而不是控件空白但筛选其实生效
    expect(select.value).toBe('70')
    expect(select.selectedOptions[0]?.textContent).toBe('70 分及以上')
    // 值仍按原数字下发:不吸附到 60 / 85,服务端语义不被悄悄放宽
    expect(currentSearch().get('minScore')).toBe('70')

    fireEvent.change(select, { target: { value: String(goodMin) } })

    expect(currentSearch().get('minScore')).toBe(String(goodMin))
    expect(select.value).toBe(String(goodMin))
    expect(select.selectedOptions[0]?.textContent).toBe(`${goodMin} 分及以上`)
    // 离开非预设值后临时选项消失,选项回到预设三档
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      '0',
      String(goodMin),
      String(CREDIT_TIER_THRESHOLDS.excellentMin),
    ])
  })

  it('空筛选值直达时控件为空,页码仍从地址栏恢复', () => {
    renderWithUrl('/shops?keyword=&category=&minScore=&page=2')

    expect((screen.getByLabelText('关键词') as HTMLInputElement).value).toBe('')
    expect((screen.getByLabelText('品类') as HTMLSelectElement).value).toBe('')
    expect((screen.getByLabelText('信用下限') as HTMLSelectElement).value).toBe('0')
    expect(currentSearch().get('page')).toBe('2')
  })
})