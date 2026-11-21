import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { RankingsFilter } from './RankingsFilter'

/**
 * 品类文本筛选(openspec/changes/add-rankings-page tasks 2.3)。
 *
 * 断言口径:
 * - 组件自持 URL(design D7):输入后地址栏出现 `category=农资`,清空后该参数消失;
 * - `category` 是自由字符串(design D5):只有文本输入,不出现下拉枚举与品类 chip;
 * - 任何品类变更都把 `page` 重置为 1(spec「筛选变化 MUST 从第 1 页重新取数」);
 * - 不做本地过滤、也不发起请求:本组只断言 URL,取数由列表侧按同一组参数完成。
 */

afterEach(cleanup)

/** 地址栏探针:渲染当前 query,供 URL 同步断言(写法沿 QuickEntries.test.tsx) */
function SearchProbe() {
  const location = useLocation()
  return <div data-testid="search-probe">{location.search}</div>
}

/** 按给定 query 进入 `/rankings`(参数经 URLSearchParams 编码,避免手写百分号转义) */
const entryWith = (params: Record<string, string>): string =>
  `/rankings?${new URLSearchParams(params).toString()}`

const renderFilter = (entry: string = '/rankings') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <RankingsFilter />
      <SearchProbe />
    </MemoryRouter>,
  )

/** 当前地址栏 query(已解码) */
const urlParams = (): URLSearchParams =>
  new URLSearchParams(screen.getByTestId('search-probe').textContent ?? '')

/** 原始 query 串:用于断言「参数整体消失」而不只是取不到值 */
const search = (): string => screen.getByTestId('search-probe').textContent ?? ''

/** 品类文本输入框(FilterBar 以筛选项 label 作为可访问名称) */
const categoryInput = (): HTMLInputElement =>
  screen.getByRole('textbox', { name: '品类' }) as HTMLInputElement

describe('红黑榜品类筛选(tasks 2.3)', () => {
  it('按地址栏恢复品类筛选:文本输入回显 category,不出现下拉枚举或品类 chip', () => {
    renderFilter(
      entryWith({ type: 'PERSON', listType: 'BLACK', category: '农资', page: '2' }),
    )

    // 刷新/直达时筛选从地址栏恢复(design D4):输入框即当前品类
    expect(categoryInput().value).toBe('农资')
    // 其它筛选参数由 tabs / 列表侧自持,本组件不改写(design D7)
    expect(urlParams().get('type')).toBe('PERSON')
    expect(urlParams().get('listType')).toBe('BLACK')
    expect(urlParams().get('page')).toBe('2')

    // 筛选条本身即 FilterBar(可访问名称缺省「筛选」)
    expect(screen.getByRole('search', { name: '筛选' })).toBeTruthy()

    // 自由字符串:不造「农资/生鲜」下拉枚举(design D5 / tasks 2.3 注意 1)
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('option')).toBeNull()

    // 响应没有品类回显字段:值只存在于输入框,不以 chip 或文案二次回显(注意 2)
    expect(screen.queryByText('农资')).toBeNull()
  })

  it('输入「农资」后地址栏带 category=农资,并保留其它筛选参数', () => {
    renderFilter(entryWith({ type: 'PERSON', listType: 'BLACK', page: '3' }))

    fireEvent.change(categoryInput(), { target: { value: '农资' } })

    expect(urlParams().get('category')).toBe('农资')
    expect(search()).toContain('category=')
    // 受控输入随 URL 更新,用户看到的就是已记录的值
    expect(categoryInput().value).toBe('农资')
    // 不清掉别人持有的参数
    expect(urlParams().get('type')).toBe('PERSON')
    expect(urlParams().get('listType')).toBe('BLACK')
  })

  it('清空后地址栏不再有 category(删除参数,而不是写成空串)', () => {
    renderFilter(
      entryWith({ type: 'MERCHANT', listType: 'RED', category: '农资', page: '2' }),
    )

    fireEvent.change(categoryInput(), { target: { value: '' } })

    expect(urlParams().has('category')).toBe(false)
    expect(search()).not.toContain('category')
    expect(categoryInput().value).toBe('')
    // 清空也是「品类变更」:同样回到第 1 页
    expect(urlParams().get('page')).toBe('1')
    expect(urlParams().get('type')).toBe('MERCHANT')
    expect(urlParams().get('listType')).toBe('RED')
  })

  it('纯空白输入等同无筛选:category 从地址栏删除,不写空白值', () => {
    renderFilter(entryWith({ category: '农资', page: '2' }))

    fireEvent.change(categoryInput(), { target: { value: '   ' } })

    expect(urlParams().has('category')).toBe(false)
    expect(categoryInput().value).toBe('')
  })

  it('品类变更即重置 page=1(不沿用旧页码)', () => {
    renderFilter(entryWith({ category: '生鲜', page: '4' }))

    fireEvent.change(categoryInput(), { target: { value: '农资' } })

    expect(urlParams().get('category')).toBe('农资')
    expect(urlParams().get('page')).toBe('1')
  })

  it('值未变化(含首尾空白差异)时不重写地址栏:不动 page', () => {
    renderFilter(entryWith({ category: '农资', page: '2' }))

    fireEvent.change(categoryInput(), { target: { value: ' 农资 ' } })

    expect(urlParams().get('category')).toBe('农资')
    expect(urlParams().get('page')).toBe('2')
  })
})