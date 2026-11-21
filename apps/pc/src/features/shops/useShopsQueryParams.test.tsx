/**
 * 找好店 URL 查询参数的用例(openspec 变更 add-shops-page · tasks 2.1 / 2.2)。
 *
 * 覆盖:
 * - 纯函数 `parseShopsParams` / `buildShopsSearchParams`:默认值、trim、超长截断、非法值回落、
 *   只写非默认值;
 * - 带完整参数直达时恢复同一组筛选与页码;
 * - 任一筛选变化后地址栏出现对应参数且页码归 1(改前在第 2 页);
 * - 历史语义:文本筛选(`keyword` / `category`)replace 不压历史,`minScore` / 翻页 / 清除 /
 *   恢复 push(清除 + 恢复用浏览器后退两次证明,不只断言值);
 * - 非法 minScore / 页码直达不抛错。
 */
import { afterEach, describe, expect, it } from 'vitest'
import type { MutableRefObject } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import type { ShopsQueryState } from './useShopsQueryParams'
import {
  buildShopsSearchParams,
  MAX_SHOPS_PAGE_SIZE,
  MAX_SHOPS_TEXT_LENGTH,
  parseShopsParams,
  SHOPS_PAGE_SIZE,
  useShopsQueryParams,
} from './useShopsQueryParams'

afterEach(() => {
  cleanup()
})

/** 解析入口:地址栏字符串 → 参数 */
const parse = (search: string) => parseShopsParams(new URLSearchParams(search))

describe('parseShopsParams · 地址栏恢复(tasks 2.2)', () => {
  it('空地址栏得到全部默认值', () => {
    expect(parse('')).toEqual({
      keyword: '',
      category: '',
      minScore: 0,
      page: 1,
      pageSize: SHOPS_PAGE_SIZE,
    })
  })

  it('带完整参数时逐项还原,不丢项也不换名', () => {
    expect(parse('keyword=餐饮&category=餐饮&minScore=60&page=2')).toEqual({
      keyword: '餐饮',
      category: '餐饮',
      minScore: 60,
      page: 2,
      pageSize: SHOPS_PAGE_SIZE,
    })
  })

  it('keyword / category 去掉首尾空白,纯空白视为未设置', () => {
    const trimmed = parse('keyword=%20餐饮%20&category=%20')
    expect(trimmed.keyword).toBe('餐饮')
    expect(trimmed.category).toBe('')
  })

  it('keyword / category 超过契约 maxLength 50 时截断到 50(解析入口归一)', () => {
    const parsed = parse(
      `keyword=${'a'.repeat(51)}&category=${encodeURIComponent('品'.repeat(51))}`,
    )
    // 整体比对与 parseShopsParams 的返回类型一致(关键字 / 品类在类型上是可选字段),
    // 同时证明两项都被截到契约上限,其余默认值未被归一过程改变
    expect(parsed).toEqual({
      keyword: 'a'.repeat(MAX_SHOPS_TEXT_LENGTH),
      category: '品'.repeat(MAX_SHOPS_TEXT_LENGTH),
      minScore: 0,
      page: 1,
      pageSize: SHOPS_PAGE_SIZE,
    })
    // 再显式锁长度:即使期望值被误改成常量本身,51 字符不进 50 也会在这里变红
    expect((parsed.keyword ?? '').length).toBe(MAX_SHOPS_TEXT_LENGTH)
    expect((parsed.category ?? '').length).toBe(MAX_SHOPS_TEXT_LENGTH)
  })

  it('恰好 50 字符不截断:边界值原样保留', () => {
    expect(parse(`keyword=${'b'.repeat(MAX_SHOPS_TEXT_LENGTH)}`).keyword).toBe(
      'b'.repeat(MAX_SHOPS_TEXT_LENGTH),
    )
  })

  it.each(['abc', '999', '-1', '101'])('非法 minScore=%s 回落「全部」且不抛错', (raw) => {
    expect(parse(`minScore=${raw}`).minScore).toBe(0)
  })

  it('minScore=70 虽不在预设三档内,仍原样解析为 70(不吸附到 60 / 85)', () => {
    const parsed = parse('minScore=70')
    expect(parsed.minScore).toBe(70)
    // 其它项保持默认:证明 70 是按数字还原,而不是被忽略后回落 0
    expect(parsed).toEqual({
      keyword: '',
      category: '',
      minScore: 70,
      page: 1,
      pageSize: SHOPS_PAGE_SIZE,
    })
  })

  it.each(['0', '-3', '2.5', 'abc'])('非法 page=%s 回落第 1 页且不抛错', (raw) => {
    expect(parse(`page=${raw}`).page).toBe(1)
  })

  it('pageSize 缺失回落 12,越界收敛到 1..100', () => {
    expect(parse('').pageSize).toBe(SHOPS_PAGE_SIZE)
    expect(parse('pageSize=1000').pageSize).toBe(MAX_SHOPS_PAGE_SIZE)
    expect(parse('pageSize=0').pageSize).toBe(1)
    expect(parse('pageSize=abc').pageSize).toBe(SHOPS_PAGE_SIZE)
  })
})

describe('buildShopsSearchParams · 只写非默认值(tasks 2.2)', () => {
  it('默认参数不写任何查询串', () => {
    expect(
      buildShopsSearchParams({
        keyword: '',
        category: '',
        minScore: 0,
        page: 1,
        pageSize: SHOPS_PAGE_SIZE,
      }).toString(),
    ).toBe('')
  })

  it('非默认值逐项写入,空白筛选不写', () => {
    const search = buildShopsSearchParams({
      keyword: ' 餐饮 ',
      category: ' ',
      minScore: 85,
      page: 3,
      pageSize: MAX_SHOPS_PAGE_SIZE,
    })
    expect(search.get('keyword')).toBe('餐饮')
    expect(search.get('category')).toBeNull()
    expect(search.get('minScore')).toBe('85')
    expect(search.get('page')).toBe('3')
    expect(search.get('pageSize')).toBe(String(MAX_SHOPS_PAGE_SIZE))
  })

  it('序列化 → 解析是同一组参数(往返一致)', () => {
    const params = {
      keyword: '餐饮',
      category: '',
      minScore: 60,
      page: 2,
      pageSize: SHOPS_PAGE_SIZE,
    }
    expect(parseShopsParams(buildShopsSearchParams(params))).toEqual(params)
  })
})

interface ProbeProps {
  api: MutableRefObject<ShopsQueryState | null>
  /** 记录每次渲染的 location.key,用于数「新增了几条历史」 */
  keys: string[]
}

function Probe({ api, keys }: ProbeProps) {
  const state = useShopsQueryParams()
  api.current = state
  const location = useLocation()
  const navigationType = useNavigationType()
  keys.push(location.key)
  return (
    <>
      <output data-testid="location-search">{location.search}</output>
      <output data-testid="location-key">{location.key}</output>
      <output data-testid="navigation-type">{navigationType}</output>
      <output data-testid="has-last-filters">{String(state.hasLastFilters)}</output>
    </>
  )
}

function BackButton() {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate(-1)}>
      返回
    </button>
  )
}

function ForwardButton() {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate(1)}>
      前进
    </button>
  )
}

function setup(initialEntry: string) {
  const api: MutableRefObject<ShopsQueryState | null> = { current: null }
  const keys: string[] = []
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Probe api={api} keys={keys} />
      <BackButton />
      <ForwardButton />
    </MemoryRouter>,
  )
  return { api, keys }
}

const stateOf = (api: MutableRefObject<ShopsQueryState | null>): ShopsQueryState => {
  const state = api.current
  if (state === null) throw new Error('hook 尚未挂载')
  return state
}

const currentSearch = (): string => screen.getByTestId('location-search').textContent ?? ''

describe('useShopsQueryParams · 读取地址栏(tasks 2.2)', () => {
  it('带完整参数直达时 params 即该组值', () => {
    const { api } = setup('/shops?keyword=餐饮&category=餐饮&minScore=60&page=2')

    expect(stateOf(api).params).toEqual({
      keyword: '餐饮',
      category: '餐饮',
      minScore: 60,
      page: 2,
      pageSize: SHOPS_PAGE_SIZE,
    })
  })

  it('空筛选值直达时视为未设置,页码照常恢复(tasks 2.2 验收)', () => {
    const { api } = setup('/shops?keyword=&category=&minScore=&page=2')
    expect(stateOf(api).params).toEqual({
      keyword: '',
      category: '',
      minScore: 0,
      page: 2,
      pageSize: SHOPS_PAGE_SIZE,
    })
  })

  it('pageSize 也进 URL:非默认值可从地址栏恢复', () => {
    const { api } = setup('/shops?page=2&pageSize=100')
    expect(stateOf(api).params.pageSize).toBe(MAX_SHOPS_PAGE_SIZE)
  })

  it('?minScore=70 直达:params.minScore 为 70,地址栏不被吸附改写', () => {
    const { api } = setup('/shops?minScore=70')

    // 契约允许 0~100 任意值:非预设档位也要原样进入请求参数,服务端语义不被悄悄放宽
    expect(stateOf(api).params.minScore).toBe(70)
    expect(new URLSearchParams(currentSearch()).get('minScore')).toBe('70')
  })

  it.each([
    '/shops?minScore=abc',
    '/shops?minScore=999',
    '/shops?page=0',
    '/shops?page=2.5',
  ])('%s 直达时回落默认值且不抛错', (entry) => {
    const { api } = setup(entry)
    expect(stateOf(api).params.minScore).toBe(0)
    expect(stateOf(api).params.page).toBe(1)
  })
})

describe('useShopsQueryParams · 写入地址栏(tasks 2.1)', () => {
  it.each([
    ['keyword', '餐饮'],
    ['category', '生鲜'],
    ['minScore', 85],
  ] as const)('改 %s 后地址栏出现该参数且页码回到 1', (name, value) => {
    const { api } = setup('/shops?page=2')
    expect(stateOf(api).params.page).toBe(2)

    act(() => {
      stateOf(api).setFilter(name, value)
    })

    const written = new URLSearchParams(currentSearch())
    expect(written.get(name)).toBe(String(value))
    expect(written.get('page')).toBeNull()
    expect(stateOf(api).params.page).toBe(1)
  })

  it('setFilter 写回也走同一归一:超长文本截断到 50', () => {
    const { api } = setup('/shops')

    act(() => {
      stateOf(api).setFilter('keyword', 'a'.repeat(51))
    })
    expect(stateOf(api).params.keyword).toBe('a'.repeat(MAX_SHOPS_TEXT_LENGTH))
    expect(new URLSearchParams(currentSearch()).get('keyword')).toBe(
      'a'.repeat(MAX_SHOPS_TEXT_LENGTH),
    )

    act(() => {
      stateOf(api).setFilter('category', '品'.repeat(60))
    })
    expect(stateOf(api).params.category).toBe('品'.repeat(MAX_SHOPS_TEXT_LENGTH))
  })

  it('关键词与品类组合为同一组请求参数,页码只归 1 一次', () => {
    const { api } = setup('/shops?page=2')

    act(() => {
      stateOf(api).setFilter('keyword', '餐饮')
    })
    act(() => {
      stateOf(api).setFilter('category', '生鲜')
    })

    // 两个筛选同时在 params 里、页码回到 1:服务端一次拿到同一组条件,不需要客户端二次过滤
    expect(stateOf(api).params).toEqual({
      keyword: '餐饮',
      category: '生鲜',
      minScore: 0,
      page: 1,
      pageSize: SHOPS_PAGE_SIZE,
    })
    const written = new URLSearchParams(currentSearch())
    expect(written.get('keyword')).toBe('餐饮')
    expect(written.get('category')).toBe('生鲜')
    expect(written.get('page')).toBeNull()
  })

  it('改品类时保留已有筛选,只把页码归 1', () => {
    const { api } = setup('/shops?keyword=餐饮&minScore=60&page=2')

    act(() => {
      stateOf(api).setFilter('category', '生鲜')
    })

    expect(stateOf(api).params).toEqual({
      keyword: '餐饮',
      category: '生鲜',
      minScore: 60,
      page: 1,
      pageSize: SHOPS_PAGE_SIZE,
    })
    expect(new URLSearchParams(currentSearch()).get('page')).toBeNull()
  })

  it('setPage 写页码;非法页码回到 1 并从 URL 删除 page', () => {
    const { api } = setup('/shops?keyword=餐饮')

    act(() => {
      stateOf(api).setPage(3)
    })
    expect(stateOf(api).params.page).toBe(3)
    expect(new URLSearchParams(currentSearch()).get('page')).toBe('3')
    expect(stateOf(api).params.keyword).toBe('餐饮')

    act(() => {
      stateOf(api).setPage(0)
    })
    expect(stateOf(api).params.page).toBe(1)
    expect(new URLSearchParams(currentSearch()).get('page')).toBeNull()
  })

  it('浏览器后退 / 前进都按地址栏恢复上一页的筛选与页码(tasks 2.2)', () => {
    const { api } = setup('/shops?keyword=餐饮&category=生鲜&page=2')

    // 翻页是 push:后退回第 2 页,前进回第 3 页,筛选保持
    act(() => {
      stateOf(api).setPage(3)
    })
    expect(stateOf(api).params).toEqual({
      keyword: '餐饮',
      category: '生鲜',
      minScore: 0,
      page: 3,
      pageSize: SHOPS_PAGE_SIZE,
    })

    // 后退:回到翻页前的那一页
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(stateOf(api).params).toEqual({
      keyword: '餐饮',
      category: '生鲜',
      minScore: 0,
      page: 2,
      pageSize: SHOPS_PAGE_SIZE,
    })

    // 前进:重新得到翻页后的页码
    fireEvent.click(screen.getByRole('button', { name: '前进' }))
    expect(stateOf(api).params).toEqual({
      keyword: '餐饮',
      category: '生鲜',
      minScore: 0,
      page: 3,
      pageSize: SHOPS_PAGE_SIZE,
    })
  })
})

describe('useShopsQueryParams · 历史语义(验收缺口 B4:文本 replace / 离散 push)', () => {
  it('连续改两次 keyword 走 replace:两次输入只占一条历史,返回不会逐字符回退', () => {
    // 注:react-router 的 replace 会重写当前条目并重新生成 `location.key`(router 行为),
    // 因此「条目数不增」用后退落点证明,而不是拿 key 是否相同当判据。
    const { api } = setup('/shops')

    act(() => {
      stateOf(api).setFilter('keyword', '餐')
    })
    expect(screen.getByTestId('navigation-type').textContent).toBe('REPLACE')

    act(() => {
      stateOf(api).setFilter('keyword', '餐饮')
    })
    expect(screen.getByTestId('navigation-type').textContent).toBe('REPLACE')
    const afterTyping = currentSearch()

    // 再 push 一条翻页,把「输入后的那一轮」压在下面,才能用返回验证它只占一条
    act(() => {
      stateOf(api).setPage(2)
    })
    const afterPage = currentSearch()
    expect(afterPage).toContain('keyword=')

    // 第一次返回:落到两次输入之后的同一轮(而不是「keyword=餐」的中间态)
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(currentSearch()).toBe(afterTyping)

    // 第二次返回:若两次输入各 push 一条,这里会落到「keyword=餐」;
    // 实际没有更早的输入态可回,说明两次输入只替换了同一条历史
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(currentSearch()).toBe(afterTyping)
  })

  it('改 minScore 与翻页走 push:各新增一条历史,后退可逐步回退', () => {
    const { api } = setup('/shops?keyword=餐饮')
    const beforeMinScore = currentSearch()

    act(() => {
      stateOf(api).setFilter('minScore', 60)
    })
    expect(screen.getByTestId('navigation-type').textContent).toBe('PUSH')
    const afterMinScore = currentSearch()

    act(() => {
      stateOf(api).setPage(2)
    })
    expect(screen.getByTestId('navigation-type').textContent).toBe('PUSH')

    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(currentSearch()).toBe(afterMinScore)
    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(currentSearch()).toBe(beforeMinScore)
  })
})

describe('useShopsQueryParams · 清除与恢复(design D4)', () => {
  it('清除后再恢复能回到上一组值,且两次都新增历史条目', () => {
    const { api, keys } = setup('/shops?keyword=餐饮&category=餐饮&minScore=60&page=2')
    const initialSearch = currentSearch()
    // 地址栏原文可能保留未编码的中文,统一用 URLSearchParams 归一后再比较语义
    const canonical = (search: string) => new URLSearchParams(search).toString()
    expect(stateOf(api).hasLastFilters).toBe(false)

    act(() => {
      stateOf(api).resetFilters()
    })

    // 清除:三个筛选清空、页码归 1,且快照可用
    expect(stateOf(api).params).toEqual({
      keyword: '',
      category: '',
      minScore: 0,
      page: 1,
      pageSize: SHOPS_PAGE_SIZE,
    })
    expect(stateOf(api).hasLastFilters).toBe(true)
    expect(screen.getByTestId('has-last-filters').textContent).toBe('true')
    const searchAfterReset = currentSearch()
    expect(new URLSearchParams(searchAfterReset).toString()).toBe('')

    act(() => {
      stateOf(api).restoreLastFilters()
    })

    // 恢复:回到上一轮的三个筛选与页码
    expect(stateOf(api).params).toEqual({
      keyword: '餐饮',
      category: '餐饮',
      minScore: 60,
      page: 2,
      pageSize: SHOPS_PAGE_SIZE,
    })
    expect(canonical(currentSearch())).toBe(canonical(initialSearch))

    // 「两次都新增历史条目」的硬证据:初始 / 清除 / 恢复 各有一条历史(key 三个且互异);
    // 若某次用了 replace,历史里只会有两条,下面的第二次返回就到不了初始地址。
    expect(new Set(keys).size).toBe(3)

    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(currentSearch()).toBe(searchAfterReset)

    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    expect(canonical(currentSearch())).toBe(canonical(initialSearch))
  })

  it('没有上一轮快照时恢复不改变地址栏,也不新增历史', () => {
    const { api, keys } = setup('/shops?keyword=餐饮')
    const before = currentSearch()
    const historyBefore = new Set(keys).size

    expect(stateOf(api).hasLastFilters).toBe(false)
    act(() => {
      stateOf(api).restoreLastFilters()
    })

    expect(currentSearch()).toBe(before)
    expect(new Set(keys).size).toBe(historyBefore)
  })
})