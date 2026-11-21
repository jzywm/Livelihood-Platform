/**
 * 红黑榜 tabs 用例(openspec/changes/add-rankings-page tasks 2.1、2.2)。
 *
 * 覆盖矩阵:
 * - 2.1 主体类型 tabs 与 URL 同步:点击「人员」→ 地址栏 `type=PERSON`、`page=1`,
 *   请求口径同步变化;缺省 `MERCHANT`;非法 `type` 回落 `MERCHANT` 且不写回地址栏;
 *   三个 tab 文案与顺序、不显示条目数;
 * - 2.2 红榜 / 黑榜切换:切到黑榜后 `listType=BLACK` 且 `page=1`;缺省 `RED`;
 *   非法 `listType` 回落 `RED` 且不写回地址栏;
 * - spec Scenario「刷新后筛选保持」:带全部筛选参数进入时选中态与请求口径按地址栏恢复,
 *   本组件不重写既有参数;
 * - 验收回灌:非法枚举表驱动(空串 / 纯空白 / 小写 / 非法值 + 非第 1 页,G3-3),
 *   以及浏览器前进 / 后退恢复选中态与页码(G3-4,design D4)。
 *
 * 边界(父 agent 裁决 4,如实说明):「列表只含服务端返回的黑榜条目」「空榜与加载中分开」
 * 「不把红榜条目改名当黑榜」由列表侧按同一组 URL 参数取数时保证;本组件只写 URL、不取数、
 * 不过滤数据,故这里只断言「组件不渲染任何条目」与「`listType` 正确落到 URL / 请求口径」。
 *
 * 控件语义(验收 G3-6):本组件是筛选器而非标签页容器,用 `role="group"` + `aria-pressed`
 * 的互斥按钮组,因此断言一律按 `button` + `pressed` 取选中项,不用 `role="tab"`。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { DEFAULT_LIST_TYPE, DEFAULT_SUBJECT_TYPE, RankingsTabs } from './RankingsTabs'

afterEach(cleanup)

/** 落点探针:渲染当前 pathname + search,用于地址栏断言(写法沿 HomeSearchBar.test.tsx) */
function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-probe">{`${location.pathname}${location.search}`}</div>
}

/** 前进 / 后退触发件:用真实 history 导航验证选中态与页码可恢复(G3-4) */
function HistoryControls() {
  const navigate = useNavigate()
  return (
    <>
      <button type="button" onClick={() => navigate(-1)}>
        后退
      </button>
      <button type="button" onClick={() => navigate(1)}>
        前进
      </button>
    </>
  )
}

/** 请求口径入参(与列表侧从同一组 URL 参数读取的字段一致) */
interface RequestParams {
  type: string
  listType: string
  page: string
}

/**
 * 请求口径探针:按 design D7 的读法从地址栏取 CRED-14 的三个筛选入参,
 * 验证「地址栏参数即请求参数」——列表侧不另存筛选状态。
 * 仅用于合法取值场景;非法值回落由组件自身用例断言,探针不重复实现归一逻辑。
 */
function RequestProbe() {
  const [params] = useSearchParams()
  const payload: RequestParams = {
    type: params.get('type') ?? DEFAULT_SUBJECT_TYPE,
    listType: params.get('listType') ?? DEFAULT_LIST_TYPE,
    page: params.get('page') ?? '1',
  }
  return <div data-testid="request-probe">{JSON.stringify(payload)}</div>
}

const renderTabs = (initialEntry = '/rankings') =>
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <RankingsTabs />
      <LocationProbe />
      <RequestProbe />
      <HistoryControls />
    </MemoryRouter>,
  )

/** 当前地址(pathname + search) */
const location = (): string => screen.getByTestId('location-probe').textContent ?? ''

/** 当前地址栏查询参数(解码后取值,不比较编码形态) */
const urlParams = (): URLSearchParams => new URLSearchParams(location().split('?')[1] ?? '')

/** 列表侧将看到的请求入参 */
const requestParams = (): RequestParams =>
  JSON.parse(screen.getByTestId('request-probe').textContent ?? '{}') as RequestParams

/** 按可访问名称取筛选项按钮(文案即 Ruling 5 指定的白话文案) */
const tab = (name: string): HTMLElement => screen.getByRole('button', { name })

const subjectTabs = (): HTMLElement => screen.getByTestId('rankings-subject-tabs')
const listTabs = (): HTMLElement => screen.getByTestId('rankings-list-tabs')

/** 某组筛选项当前选中项(`aria-pressed=true`)的契约原值,组内只会有一个 */
const selectedOf = (container: HTMLElement): string | null =>
  within(container).getByRole('button', { pressed: true }).getAttribute('data-value')

describe('主体类型 tabs · 与 URL 同步(tasks 2.1)', () => {
  it('缺省:地址栏无筛选参数时选中「商户」与「红榜」,且不写回地址栏', () => {
    renderTabs()

    expect(selectedOf(subjectTabs())).toBe('MERCHANT')
    expect(selectedOf(listTabs())).toBe('RED')
    // 缺省值只用于展示与读取,不在挂载时改写地址栏(父 agent 裁决 2)
    expect(location()).toBe('/rankings')
    expect(requestParams()).toEqual({ type: 'MERCHANT', listType: 'RED', page: '1' })
  })

  it('点击「人员」→ 地址栏出现 type=PERSON 且回到第 1 页,请求参数同步变化', () => {
    renderTabs()

    fireEvent.click(tab('人员'))

    expect(urlParams().get('type')).toBe('PERSON')
    expect(urlParams().get('page')).toBe('1')
    // 选中态随地址栏切换,旧主体类型不再是选中项
    expect(selectedOf(subjectTabs())).toBe('PERSON')
    expect(selectedOf(listTabs())).toBe('RED')
    // 请求口径(列表侧读取的三个入参)同步为 PERSON + 第 1 页
    expect(requestParams()).toEqual({ type: 'PERSON', listType: 'RED', page: '1' })
  })

  it('点击「供应商」→ 地址栏出现 type=SUPPLIER 且回到第 1 页', () => {
    renderTabs()

    fireEvent.click(tab('供应商'))

    expect(urlParams().get('type')).toBe('SUPPLIER')
    expect(urlParams().get('page')).toBe('1')
    expect(selectedOf(subjectTabs())).toBe('SUPPLIER')
    expect(requestParams().type).toBe('SUPPLIER')
  })

  it('三个筛选项的文案与顺序为「商户 / 人员 / 供应商」,且不显示条目数(契约没有 count)', () => {
    renderTabs()

    expect(within(subjectTabs()).getAllByRole('button').map((node) => node.textContent)).toEqual([
      '商户',
      '人员',
      '供应商',
    ])
    expect(within(listTabs()).getAllByRole('button').map((node) => node.textContent)).toEqual([
      '红榜',
      '黑榜',
    ])
    // 不显示各筛选项的条目数:文案里不出现数字、括号计数等形态
    expect(subjectTabs().textContent).not.toMatch(/\d|[（(]\s*\d+\s*[)）]/)
    expect(listTabs().textContent).not.toMatch(/\d|[（(]\s*\d+\s*[)）]/)
  })

  /**
   * 非法 `type` 边界表(G3-3):空串、纯空白、大小写不符、以及非法值 + 非第 1 页。
   * 四者都只在读取侧回落 `MERCHANT`,MUST NOT 改写地址栏(尤其不得把 page 重置为 1)。
   */
  const INVALID_TYPE_CASES = [
    { name: '空串', entry: '/rankings?type=', rawType: '', rawPage: null },
    { name: '纯空白(%20)', entry: '/rankings?type=%20', rawType: ' ', rawPage: null },
    {
      name: '小写 person(枚举区分大小写)',
      entry: '/rankings?type=person',
      rawType: 'person',
      rawPage: null,
    },
    {
      name: '非法值 + page=3',
      entry: '/rankings?type=ALIEN&page=3',
      rawType: 'ALIEN',
      rawPage: '3',
    },
  ] as const

  it.each(INVALID_TYPE_CASES)(
    '非法 type[$name] 回落「商户」且不写回地址栏',
    ({ entry, rawType, rawPage }) => {
      renderTabs(entry)

      expect(selectedOf(subjectTabs())).toBe('MERCHANT')
      // 非法值只在读取侧回落,地址栏保持用户原样(design D4 / 父 agent 裁决 2)
      expect(urlParams().get('type')).toBe(rawType)
      // 关键边界:非法值不得触发任何写入,`page` 保持原值(无 page 时仍无 page)
      expect(urlParams().get('page')).toBe(rawPage)
    },
  )

  it('切换主体类型重置 page=1,并保留其它组件自持的参数(品类 / 红黑)', () => {
    renderTabs('/rankings?type=MERCHANT&listType=BLACK&category=%E5%86%9C%E8%B5%84&page=3')

    fireEvent.click(tab('人员'))

    expect(urlParams().get('type')).toBe('PERSON')
    expect(urlParams().get('page')).toBe('1')
    // 本组件只改 type 与 page,其余参数原样保留
    expect(urlParams().get('listType')).toBe('BLACK')
    expect(urlParams().get('category')).toBe('农资')
  })

  it('点击当前已选中的 tab 不改动地址栏(避免无意义导航与历史膨胀)', () => {
    renderTabs('/rankings?type=PERSON&page=2')

    fireEvent.click(tab('人员'))

    expect(location()).toBe('/rankings?type=PERSON&page=2')
  })
})

describe('红榜 / 黑榜切换(tasks 2.2)', () => {
  it('缺省选中「红榜」;点击「黑榜」→ 地址栏 listType=BLACK 且回到第 1 页', () => {
    renderTabs()

    expect(selectedOf(listTabs())).toBe('RED')

    fireEvent.click(tab('黑榜'))

    expect(urlParams().get('listType')).toBe('BLACK')
    expect(urlParams().get('page')).toBe('1')
    expect(selectedOf(listTabs())).toBe('BLACK')
    // 主体类型不因切榜而变
    expect(selectedOf(subjectTabs())).toBe('MERCHANT')
    // 列表侧只会按 listType=BLACK 取服务端数据,不在前端按分数重分(design D2)
    expect(requestParams()).toEqual({ type: 'MERCHANT', listType: 'BLACK', page: '1' })
  })

  it('切换黑榜重置 page=1,保留主体类型与品类', () => {
    renderTabs('/rankings?type=SUPPLIER&listType=RED&category=%E5%86%9C%E8%B5%84&page=4')

    fireEvent.click(tab('黑榜'))

    expect(urlParams().get('listType')).toBe('BLACK')
    expect(urlParams().get('page')).toBe('1')
    expect(urlParams().get('type')).toBe('SUPPLIER')
    expect(urlParams().get('category')).toBe('农资')
    expect(requestParams()).toEqual({ type: 'SUPPLIER', listType: 'BLACK', page: '1' })
  })

  it('非法 listType 回落「红榜」:不抛错、不写回地址栏', () => {
    expect(() => renderTabs('/rankings?listType=GREEN')).not.toThrow()

    expect(selectedOf(listTabs())).toBe('RED')
    expect(location()).toBe('/rankings?listType=GREEN')
  })

  it('本组件只输出两组 tab、不渲染任何条目:黑榜内容只能来自服务端返回', () => {
    renderTabs('/rankings?listType=RED')

    fireEvent.click(tab('黑榜'))

    // 不把红榜条目改个标题当黑榜:组件根本不解包、不过滤、不改写榜单条目
    expect(screen.getByTestId('rankings-tabs').textContent).toBe('商户人员供应商红榜黑榜')
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
    expect(screen.getByTestId('rankings-tabs').textContent).not.toMatch(/分|名次|排队|距离/)
  })
})

describe('刷新后筛选保持(spec Scenario「刷新后筛选保持」)', () => {
  it('带主体类型 / 红黑 / 品类 / 页码刷新:选中态与请求口径按地址栏恢复', () => {
    renderTabs('/rankings?type=SUPPLIER&listType=BLACK&category=%E5%86%9C%E8%B5%84&page=2')

    expect(selectedOf(subjectTabs())).toBe('SUPPLIER')
    expect(selectedOf(listTabs())).toBe('BLACK')
    // 组件不重写既有参数:地址栏与刷新前一致(品位仍为「农资」,页码仍为第 2 页)
    expect(location()).toBe(
      '/rankings?type=SUPPLIER&listType=BLACK&category=%E5%86%9C%E8%B5%84&page=2',
    )
    expect(urlParams().get('category')).toBe('农资')
    expect(requestParams()).toEqual({ type: 'SUPPLIER', listType: 'BLACK', page: '2' })
  })

  it('显式缺省参数与缺参等价:type=MERCHANT&listType=RED&page=1 与默认选中态一致', () => {
    renderTabs('/rankings?type=MERCHANT&listType=RED&page=1')

    expect(selectedOf(subjectTabs())).toBe('MERCHANT')
    expect(selectedOf(listTabs())).toBe('RED')
    expect(requestParams()).toEqual({ type: 'MERCHANT', listType: 'RED', page: '1' })
  })
})

describe('浏览器前进 / 后退恢复筛选(design D4,G3-4)', () => {
  it('点「人员」后后退:选中态与地址栏回到切换前(含 page),前进再回到「人员」', () => {
    // 切换前停在第 2 页且无 type:后退必须连页码一起恢复,不能被切 tab 时写入的 page=1 污染
    renderTabs('/rankings?page=2')

    expect(selectedOf(subjectTabs())).toBe('MERCHANT')
    expect(urlParams().get('page')).toBe('2')

    fireEvent.click(tab('人员'))
    // 切换前已有 page,故参数顺序为 page 在前(type 追加、page 原位改 1)
    expect(location()).toBe('/rankings?page=1&type=PERSON')
    expect(selectedOf(subjectTabs())).toBe('PERSON')

    // 后退:回到切换前的地址与选中态(缺省商户 + 第 2 页)
    fireEvent.click(screen.getByRole('button', { name: '后退' }))
    expect(location()).toBe('/rankings?page=2')
    expect(selectedOf(subjectTabs())).toBe('MERCHANT')
    expect(urlParams().get('page')).toBe('2')

    // 前进:重新落到「人员」+ 第 1 页
    fireEvent.click(screen.getByRole('button', { name: '前进' }))
    expect(location()).toBe('/rankings?page=1&type=PERSON')
    expect(selectedOf(subjectTabs())).toBe('PERSON')
    expect(requestParams()).toEqual({ type: 'PERSON', listType: 'RED', page: '1' })
  })
})