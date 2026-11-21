import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import {
  ApiError,
  toEmpty,
  toError,
  toForbidden,
  toLoading,
  toSuccess,
} from '@minsheng/api-client'
import { CARD_SKELETON_METRICS } from '@minsheng/ui'
import { DataStateBoundary } from './DataStateBoundary'

afterEach(cleanup)

interface Row {
  id: string
}

const ROWS: Row[] = [{ id: 'A-001' }]

const renderIn = (node: ReactElement) => render(<MemoryRouter>{node}</MemoryRouter>)

const region = () => screen.getByTestId('data-region')

describe('DataStateBoundary · 四态渲染(每个状态都有可查的渲染断言)', () => {
  it('loading:渲染骨架屏而非整页转圈', () => {
    renderIn(
      <DataStateBoundary label="示例区域" state={toLoading<Row[]>()} shape={{ rows: 2, columns: 3 }}>
        {() => <p>数据</p>}
      </DataStateBoundary>,
    )

    expect(region().dataset.state).toBe('loading')
    const table = region().querySelector('table') as HTMLTableElement
    expect(table.querySelectorAll('thead th')).toHaveLength(3)
    expect(table.querySelectorAll('tbody tr')).toHaveLength(2)
  })

  it('empty:可理解的空态 + 引导动作', () => {
    const onRetry = vi.fn()
    renderIn(
      <DataStateBoundary label="示例区域" state={toEmpty<Row[]>()} onRetry={onRetry}>
        {() => <p>数据</p>}
      </DataStateBoundary>,
    )

    expect(region().dataset.state).toBe('empty')
    expect(screen.getByText('该区域暂无数据')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('error:失败原因 + 重试动作,可点击重试', () => {
    const onRetry = vi.fn()
    renderIn(
      <DataStateBoundary
        label="示例区域"
        state={toError<Row[]>(new ApiError('网关不可达', { kind: 'network' }))}
        onRetry={onRetry}
      >
        {() => <p>数据</p>}
      </DataStateBoundary>,
    )

    expect(region().dataset.state).toBe('error')
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText('网关不可达')).toBeTruthy()
    expect(screen.getByText('网络异常,请检查网络后重试')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('error:超时与未登录给各自的下一步提示', () => {
    const { unmount } = renderIn(
      <DataStateBoundary
        label="示例区域"
        state={toError<Row[]>(new ApiError('请求超时', { kind: 'timeout' }))}
      >
        {() => <p>数据</p>}
      </DataStateBoundary>,
    )
    expect(screen.getByText('请求超时,请稍后重试')).toBeTruthy()
    unmount()

    renderIn(
      <DataStateBoundary
        label="示例区域"
        state={toError<Row[]>(new ApiError('登录已失效', { kind: 'unauthenticated' }))}
      >
        {() => <p>数据</p>}
      </DataStateBoundary>,
    )
    expect(screen.getByText('登录状态已失效,请重新登录')).toBeTruthy()
  })

  it('forbidden:无权限说明 + 返回入口,不空白、不弹窗、不按有权限渲染', () => {
    renderIn(
      <DataStateBoundary label="示例区域" state={toForbidden<Row[]>()}>
        {() => <p>已授权的业务数据</p>}
      </DataStateBoundary>,
    )

    expect(region().dataset.state).toBe('forbidden')
    expect(screen.getByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(screen.getByText('无权限访问该资源')).toBeTruthy()
    expect(screen.getByRole('link', { name: '返回工作台' })).toBeTruthy()
    expect(region().textContent).not.toBe('')
    expect(screen.queryByText('已授权的业务数据')).toBeNull()
    expect(region().querySelector('table')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('success:渲染数据本身', () => {
    renderIn(
      <DataStateBoundary label="示例区域" state={toSuccess<Row[]>(ROWS)}>
        {(rows) => <ul>{rows.map((row) => <li key={row.id}>{row.id}</li>)}</ul>}
      </DataStateBoundary>,
    )

    expect(region().dataset.state).toBe('success')
    expect(screen.getByText('A-001')).toBeTruthy()
  })
})

/** 卡片网格的成功态数据:三张卡,与下方骨架的卡片数对齐 */
const CARD_ROWS: Row[] = [{ id: 'A-001' }, { id: 'A-002' }, { id: 'A-003' }]

/**
 * 成功态卡片网格:每卡四个子块(头像 / 标题 / 副信息 / 商品媒体),子块带 `data-card-block`
 * 供骨架逐项比对「每卡子块数」。
 */
const successCardGrid = (rows: Row[]) => (
  <ul data-testid="success-card-grid">
    {rows.map((row) => (
      <li key={row.id} data-testid="success-card">
        <span data-card-block="avatar" />
        <span data-card-block="title">{row.id}</span>
        <span data-card-block="meta">信用分 90</span>
        <span data-card-block="media" />
      </li>
    ))}
  </ul>
)

describe('DataStateBoundary · 卡片网格骨架(1.1)', () => {
  it('cards:骨架的卡片数与每卡子块数与成功态一致,头像/商品占位尺寸取 Skeleton 度量常量', () => {
    renderIn(
      <>
        <DataStateBoundary
          label="商户列表骨架"
          testId="merchant-cards-skeleton"
          state={toLoading<Row[]>()}
          shape={{ shape: 'cards', count: CARD_ROWS.length, withAvatar: true, withMedia: true }}
        >
          {() => null}
        </DataStateBoundary>
        <DataStateBoundary
          label="商户列表"
          testId="merchant-cards-content"
          state={toSuccess<Row[]>(CARD_ROWS)}
        >
          {successCardGrid}
        </DataStateBoundary>
      </>,
    )

    const skeletonRegion = screen.getByTestId('merchant-cards-skeleton')
    const contentRegion = screen.getByTestId('merchant-cards-content')
    // 骨架不是表格:卡片形态走 Skeleton 的 cards 分支
    expect(skeletonRegion.querySelector('table')).toBeNull()

    const skeletonCards = Array.from(skeletonRegion.querySelectorAll('[data-skeleton-card]'))
    const successCards = Array.from(within(contentRegion).getAllByTestId('success-card'))
    // 卡片数一致
    expect(skeletonCards).toHaveLength(successCards.length)
    expect(skeletonCards).toHaveLength(CARD_ROWS.length)

    // 每卡子块数一致:骨架每卡 = 头像 1 + 文本行 2 + 商品占位 1,成功态每卡 4 个子块
    const successBlocksPerCard = successCards[0].querySelectorAll('[data-card-block]').length
    const skeletonBlocksPerCard = skeletonCards.map(
      (card) => card.querySelectorAll('[data-skeleton-block]').length,
    )
    expect(skeletonBlocksPerCard).toEqual(CARD_ROWS.map(() => successBlocksPerCard))
    expect(successBlocksPerCard).toBe(4)

    // 头像与商品占位尺寸取 Skeleton 的卡片度量常量,不在此另写尺寸字面量
    const firstCard = skeletonCards[0]
    const avatar = firstCard.querySelector('[data-skeleton-block="avatar"]') as HTMLElement
    expect(avatar.style.width).toBe(`${CARD_SKELETON_METRICS.avatarSize}px`)
    expect(avatar.style.height).toBe(`${CARD_SKELETON_METRICS.avatarSize}px`)
    const media = firstCard.querySelector('[data-skeleton-block="goods"]') as HTMLElement
    expect(media.style.height).toBe(CARD_SKELETON_METRICS.goodsHeight)
    const textLine = firstCard.querySelector('[data-skeleton-block="text"]') as HTMLElement
    expect(textLine.style.height).toBe(`${CARD_SKELETON_METRICS.textLineHeight}px`)

    // 未开启减弱动效时 shimmer 正常挂载(与下一条「减弱动效」用例互为反证,避免空断言)
    expect(skeletonRegion.querySelector('[style*="animation-name"]')).not.toBeNull()
  })

  it('不传 shape 时按表格骨架渲染,与既有调用(pick 表格四件)完全一致', () => {
    renderIn(
      <DataStateBoundary label="示例区域" state={toLoading<Row[]>()}>
        {() => <p>数据</p>}
      </DataStateBoundary>,
    )

    // 不传 shape 落到表格形态:Skeleton 缺省 3 列 × 3 行 + 表头行,且不出现卡片骨架
    const table = region().querySelector('table') as HTMLTableElement
    expect(table).not.toBeNull()
    expect(table.querySelectorAll('thead th')).toHaveLength(3)
    expect(table.querySelectorAll('tbody tr')).toHaveLength(3)
    expect(region().querySelector('[data-skeleton-card]')).toBeNull()
  })

  it('cards:加载转成功时容器仍是同一个 section 节点,data-testid 不变', () => {
    const { rerender } = render(
      <MemoryRouter>
        <DataStateBoundary
          label="商户列表"
          state={toLoading<Row[]>()}
          shape={{ shape: 'cards', count: 2 }}
        >
          {() => <p>数据</p>}
        </DataStateBoundary>
      </MemoryRouter>,
    )
    const section = screen.getByTestId('data-region')
    expect(section.dataset.state).toBe('loading')

    rerender(
      <MemoryRouter>
        <DataStateBoundary
          label="商户列表"
          state={toSuccess<Row[]>(CARD_ROWS)}
          shape={{ shape: 'cards', count: 2 }}
        >
          {successCardGrid}
        </DataStateBoundary>
      </MemoryRouter>,
    )

    expect(screen.getByTestId('data-region')).toBe(section)
    expect(section.dataset.state).toBe('success')
  })

  it('cards:系统开启减弱动效时不播放 shimmer,占位块仍可见', () => {
    const originalMatchMedia = window.matchMedia
    window.matchMedia = ((query: string) => ({
      ...originalMatchMedia(query),
      matches: true,
    })) as typeof window.matchMedia
    try {
      renderIn(
        <DataStateBoundary
          label="商户列表"
          state={toLoading<Row[]>()}
          shape={{ shape: 'cards', count: 2 }}
        >
          {() => <p>数据</p>}
        </DataStateBoundary>,
      )

      // 占位块仍在(卡片与子块都没被隐藏)
      expect(region().querySelectorAll('[data-skeleton-card]')).toHaveLength(2)
      expect(region().querySelectorAll('[data-skeleton-block]').length).toBeGreaterThan(0)
      // 不加动画属性、也不注入 shimmer 关键帧
      expect(region().querySelector('[style*="animation-name"]')).toBeNull()
      expect(region().querySelector('style')).toBeNull()
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })
})

describe('DataStateBoundary · 空态/错误态业务文案(1.2)', () => {
  it('empty:业务标题与说明替换通用文案,引导动作仍可点击', () => {
    const onEmptyAction = vi.fn()
    renderIn(
      <DataStateBoundary
        label="商户列表"
        state={toEmpty<Row[]>()}
        emptyTitle="暂无符合条件的商户"
        emptyDescription="换个关键词或放宽分数下限再试试"
        emptyAction={
          <button type="button" onClick={onEmptyAction}>
            清空筛选
          </button>
        }
      >
        {() => <p>数据</p>}
      </DataStateBoundary>,
    )

    expect(screen.getByRole('heading', { name: '暂无符合条件的商户' })).toBeTruthy()
    expect(screen.getByText('换个关键词或放宽分数下限再试试')).toBeTruthy()
    // 通用占位文案被业务文案替换,不并存
    expect(screen.queryByText('该区域暂无数据')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '清空筛选' }))
    expect(onEmptyAction).toHaveBeenCalledTimes(1)
  })

  it('empty:说明与引导动作分槽渲染,同一句说明只出现一次', () => {
    renderIn(
      <DataStateBoundary
        label="红黑榜"
        state={toEmpty<Row[]>()}
        emptyDescription="本周暂无上榜"
        emptyAction={<a href="/shops">去逛找好店</a>}
      >
        {() => <p>数据</p>}
      </DataStateBoundary>,
    )

    expect(screen.getAllByText('本周暂无上榜')).toHaveLength(1)
    expect(screen.getByRole('link', { name: '去逛找好店' })).toBeTruthy()
    // 业务说明存在时不再补通用文案,避免同一语义出现两遍
    expect(screen.queryByText('该区域暂无数据')).toBeNull()
  })

  it('error:errorTitle 只替换标题,kind 提示与 traceId 不丢', () => {
    const onRetry = vi.fn()
    renderIn(
      <DataStateBoundary
        label="商户列表"
        state={toError<Row[]>(
          new ApiError('商户查询失败', { kind: 'network', traceId: 'trace-g1' }),
        )}
        errorTitle="商户列表加载失败"
        onRetry={onRetry}
      >
        {() => <p>数据</p>}
      </DataStateBoundary>,
    )

    expect(screen.getByRole('heading', { name: '商户列表加载失败' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: '加载失败' })).toBeNull()
    // kind 提示与 traceId 原样保留
    expect(screen.getByText('网络异常,请检查网络后重试')).toBeTruthy()
    expect(screen.getByText('链路追踪:trace-g1')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

describe('DataStateBoundary · 对象不存在态(1.3)', () => {
  it('error:3006 呈现独立的不存在说明与返回动作,而非空态/通用错误', () => {
    const onRetry = vi.fn()
    renderIn(
      <DataStateBoundary
        label="商户详情"
        state={toError<Row[]>(
          new ApiError('商户不存在', { kind: 'business', code: 3006, status: 200, traceId: 't-3006' }),
        )}
        onRetry={onRetry}
      >
        {() => <p>已加载的商户详情</p>}
      </DataStateBoundary>,
    )

    // RequestState 不新增状态:仍是 error,另给不存在标记
    expect(region().dataset.state).toBe('error')
    expect(region().dataset.notFound).toBe('true')
    expect(screen.getByRole('heading', { name: '对象不存在' })).toBeTruthy()
    expect(screen.getByText('商户不存在')).toBeTruthy()
    expect(screen.getByRole('link', { name: '返回工作台' })).toBeTruthy()
    // 不落空态、不落通用错误态(无 alert、无重试、无通用错误文案)
    expect(screen.queryByText('该区域暂无数据')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
    expect(screen.queryByText('请求未完成,请稍后重试')).toBeNull()
    expect(screen.queryByText('已加载的商户详情')).toBeNull()
  })

  it('error:HTTP 404 同样按不存在呈现,页面文案与动作可替换', () => {
    renderIn(
      <DataStateBoundary
        label="店铺详情"
        state={toError<Row[]>(new ApiError('未找到该店铺', { kind: 'http', status: 404 }))}
        notFoundTitle="店铺不存在"
        notFoundDescription="该店铺可能已关闭或链接已失效"
        notFoundAction={<a href="/shops">返回找好店</a>}
      >
        {() => <p>已加载的店铺详情</p>}
      </DataStateBoundary>,
    )

    expect(region().dataset.notFound).toBe('true')
    expect(screen.getByRole('heading', { name: '店铺不存在' })).toBeTruthy()
    expect(screen.getByText('该店铺可能已关闭或链接已失效')).toBeTruthy()
    expect(screen.getByRole('link', { name: '返回找好店' })).toBeTruthy()
  })

  it('error:401 / 5xx 与自定义谓词不被当成不存在态', () => {
    // 401:登录失效走通用错误态
    const first = renderIn(
      <DataStateBoundary
        label="商户列表"
        state={toError<Row[]>(new ApiError('登录已失效', { kind: 'unauthenticated', status: 401 }))}
      >
        {() => <p>数据</p>}
      </DataStateBoundary>,
    )
    expect(region().dataset.notFound).toBeUndefined()
    expect(screen.getByRole('heading', { name: '加载失败' })).toBeTruthy()
    first.unmount()

    // 5xx:服务不可用走通用错误态,保留 kind 提示
    const second = renderIn(
      <DataStateBoundary
        label="商户列表"
        state={toError<Row[]>(new ApiError('服务暂不可用', { kind: 'http', status: 503 }))}
      >
        {() => <p>数据</p>}
      </DataStateBoundary>,
    )
    expect(region().dataset.notFound).toBeUndefined()
    expect(screen.queryByRole('heading', { name: '对象不存在' })).toBeNull()
    expect(screen.getByText('服务暂时不可用,请稍后重试')).toBeTruthy()
    second.unmount()

    // 自定义谓词覆盖缺省判据:3006 也可按通用错误处理
    renderIn(
      <DataStateBoundary
        label="商户详情"
        state={toError<Row[]>(
          new ApiError('商户不存在', { kind: 'business', code: 3006, status: 200 }),
        )}
        isNotFound={() => false}
      >
        {() => <p>数据</p>}
      </DataStateBoundary>,
    )
    expect(region().dataset.notFound).toBeUndefined()
    expect(screen.queryByRole('heading', { name: '对象不存在' })).toBeNull()
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})
