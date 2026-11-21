import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ApiError, toEmpty, toError, toForbidden, toLoading, toSuccess } from '@minsheng/api-client'
import type { RequestState } from '@minsheng/api-client'
import { ShopPosts } from './ShopPosts'
import { useShopPosts } from './data/posts'
import type { MerchantPostItem } from './data/posts'

/**
 * 店铺动态区单测(tasks 3.1 · spec Requirement「店铺动态流独立取数」+
 * 「两个数据区各自覆盖四态」,design.md D5;文案对齐
 * `apps/docs/原型/一店一档-S02-四态文案.md` §3)。
 *
 * 取数 hook 用 `vi.mock` 替身:同一份 `isPublishedPost` 仍取真实实现(只替换 `useShopPosts`),
 * 四态由替身逐个驱动——本组件只负责「按商户取数」与「成功态长什么样」,
 * 请求细节由 data/posts.test.ts 覆盖。
 *
 * 用例覆盖:
 * 1. 加载态:容器 `shop-posts` 存在,骨架卡片数独立断言为 5,切换成功态不重建容器;
 * 2. 空态:文档文案(标题 + 说明 + 「重新加载动态」)且无条目;
 * 3. 错误态:标题「店铺动态加载失败」+ 单独「重试」,点击触发 retry;
 * 4. 无权限态:容器的 forbidden 分支(403),动作「返回找好店」,不给重试;
 * 5. 成功态:只渲染 `PUBLISHED`,fixture 的 `mediaKeys` 原值不进 DOM(文本 + 属性),本区无 `img`;
 * 6. 防御洞(GAP-2):二次过滤后为空 → 落空态文案,容器节点不重建;
 * 7. 边界(GAP-5):`mediaKeys: []` 单条、超长正文、`<script>` 被转义、`createdAt` 非法。
 */

vi.mock('./data/posts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./data/posts')>()
  return { ...actual, useShopPosts: vi.fn() }
})

const MERCHANT_ID = 'mer_202601001'

/** 契约形状的一条店铺动态;用例按需覆盖字段 */
const makePost = (overrides: Partial<MerchantPostItem>): MerchantPostItem => ({
  postId: 'mpost_20260115001',
  merchantId: MERCHANT_ID,
  merchantName: '张*农资',
  type: 'IMAGE',
  content: '新到复合肥 50kg 装，本周到货',
  mediaKeys: ['civic/post/2026/01/15/p001.jpg'],
  status: 'PUBLISHED',
  createdAt: '2026-01-15T01:00:00Z',
  ...overrides,
})

const PUBLISHED_IMAGE_POST = makePost({})

const PUBLISHED_TEXT_POST = makePost({
  postId: 'mpost_20260115002',
  type: 'TEXT',
  content: '今日营业至 20:00，农技咨询照常',
  mediaKeys: ['civic/post/2026/01/15/p002.jpg'],
  createdAt: '2026-01-15T00:30:00Z',
})

/** 混入审核中 / 已拦截样本:渲染层必须只出 `PUBLISHED`(防御性二次过滤) */
const MIXED_POSTS: MerchantPostItem[] = [
  PUBLISHED_IMAGE_POST,
  makePost({
    postId: 'mpost_20260115003',
    type: 'VIDEO',
    content: '审核中的动态正文',
    mediaKeys: ['civic/post/2026/01/15/v001.mp4'],
    status: 'REVIEWING',
    createdAt: '2026-01-15T02:00:00Z',
  }),
  PUBLISHED_TEXT_POST,
  makePost({
    postId: 'mpost_20260114004',
    content: '已拦截的违规正文',
    mediaKeys: ['civic/post/2026/01/14/p004.jpg'],
    status: 'REJECTED',
    createdAt: '2026-01-14T02:00:00Z',
  }),
]

/** 让 `useShopPosts` 返回指定四态(替身),返回本次的重试函数供点击断言 */
const serveState = (
  state: RequestState<MerchantPostItem[]>,
  retry = vi.fn(),
): ReturnType<typeof vi.fn> => {
  vi.mocked(useShopPosts).mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry,
  })
  return retry
}

/** 被测组件的渲染树:id 由「页面」传入,测试按各用例替换(不读路由) */
const view = () =>
  render(
    <MemoryRouter>
      <ShopPosts merchantId={MERCHANT_ID} />
    </MemoryRouter>,
  )

const region = (): HTMLElement => screen.getByTestId('shop-posts')

/**
 * 本区容器上的全部属性值 + 全部文本(GAP-4①):
 * 用 fixture 里的对象键原值比对,fixture 换成什么键都能查出来,不依赖某个固定前缀。
 */
const regionSurface = (root: HTMLElement): string => {
  const attributes = [root, ...Array.from(root.querySelectorAll('*'))].flatMap((node) =>
    Array.from(node.attributes).map((attribute) => attribute.value),
  )
  return `${attributes.join(' ')} ${root.textContent ?? ''} ${root.innerHTML}`
}

beforeEach(() => {
  vi.mocked(useShopPosts).mockReset()
})

afterEach(() => {
  cleanup()
})

describe('店铺动态区 · CIVIC-20(tasks 3.1 / design.md D5)', () => {
  it('加载态:按传入的 merchantId 取数,骨架 5 张卡且与成功态同构,容器不重建', () => {
    serveState(toLoading())
    const rendered = view()

    // id 由页面传入,组件不读路由:取数只认这一个 merchantId
    expect(useShopPosts).toHaveBeenCalledWith(MERCHANT_ID)
    expect(useShopPosts).toHaveBeenCalledTimes(1)

    // 四态容器在加载态就已存在(结构锚点),区域标题常驻
    const regionBefore = region()
    expect(regionBefore.dataset.state).toBe('loading')
    expect(screen.getByRole('heading', { name: '店铺动态' })).toBeTruthy()
    expect(screen.getByTestId('shop-posts-skeleton')).toBeTruthy()

    // 骨架卡片数独立断言为 5(首屏条数,与成功态同构),不用被测组件自己的常量自证
    expect(regionBefore.querySelectorAll('[data-skeleton-card]')).toHaveLength(5)
    // 加载态不放按钮、不出现条目或空态文案(四态文案 §3 加载行)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryAllByTestId('shop-posts-item')).toHaveLength(0)
    expect(screen.queryByText('暂无店铺动态')).toBeNull()

    // 数据到达:同一 `shop-posts` 容器换内容不换节点(加载不跳动)
    serveState(toSuccess([PUBLISHED_IMAGE_POST]))
    rendered.rerender(
      <MemoryRouter>
        <ShopPosts merchantId={MERCHANT_ID} />
      </MemoryRouter>,
    )

    expect(screen.getByTestId('shop-posts')).toBe(regionBefore)
    expect(regionBefore.dataset.state).toBe('success')
    expect(screen.getAllByTestId('shop-posts-item')).toHaveLength(1)
  })

  it('空态:标题 + 说明 + 「重新加载动态」,无条目、无假动作(四态文案 §3 空行)', () => {
    const retry = serveState(toEmpty())
    view()

    expect(region().dataset.state).toBe('empty')
    expect(screen.getByText('暂无店铺动态')).toBeTruthy()
    expect(screen.getByText('该商户还没有发布动态；档案信息可正常查看。')).toBeTruthy()
    expect(screen.queryAllByTestId('shop-posts-item')).toHaveLength(0)
    expect(screen.queryByTestId('shop-posts-list')).toBeNull()

    // 空态只有文档规定的动作「重新加载动态」,它就是 retry
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0].textContent).toBe('重新加载动态')

    fireEvent.click(buttons[0])
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('错误态:标题「店铺动态加载失败」+ 单独「重试」,点击触发 retry,不呈现条目', () => {
    const failure = new ApiError('店铺动态服务暂时不可用', { kind: 'network' })
    const retry = serveState(toError(failure))
    view()

    expect(region().dataset.state).toBe('error')
    expect(screen.getByRole('alert')).toBeTruthy()
    // 标题来自文档,不落回容器缺省的「加载失败」
    expect(screen.getByRole('heading', { name: '店铺动态加载失败' })).toBeTruthy()
    expect(screen.getByText('店铺动态服务暂时不可用')).toBeTruthy()
    expect(screen.queryAllByTestId('shop-posts-item')).toHaveLength(0)

    // 动态失败只在动态区表达:错误态不冒充无权限态(无权限只在 forbidden 分支出现)
    expect(screen.queryByRole('heading', { name: '无权限' })).toBeNull()

    // 重试按钮是本区自己的动作,单独可点
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('无权限态:走容器的 forbidden 分支(403),动作「返回找好店」,不给重试', () => {
    serveState(toForbidden('当前账号无权查看该店铺动态'))
    view()

    expect(region().dataset.state).toBe('forbidden')
    expect(screen.getByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(screen.getByText('当前账号无权查看该店铺动态')).toBeTruthy()
    // 文档动作是「返回找好店」→ /shops,不落回容器缺省的「返回工作台」
    expect(screen.getByRole('link', { name: '返回找好店' }).getAttribute('href')).toBe('/shops')
    expect(screen.queryByRole('link', { name: '返回工作台' })).toBeNull()

    // 无权限不是错误:不给重试按钮、不出条目、不弹 alert
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryAllByTestId('shop-posts-item')).toHaveLength(0)
  })

  it('成功态:只渲染 PUBLISHED;fixture 的 mediaKeys 原值不进 DOM,本区无 img', () => {
    serveState(toSuccess(MIXED_POSTS))
    view()

    expect(region().dataset.state).toBe('success')
    expect(region().getAttribute('aria-label')).toBe('店铺动态')

    // 四条数据里只有两条 PUBLISHED:审核中 / 已拦截的正文都不出现
    expect(screen.getAllByTestId('shop-posts-item')).toHaveLength(2)
    expect(screen.getByText('新到复合肥 50kg 装，本周到货')).toBeTruthy()
    expect(screen.getByText('今日营业至 20:00，农技咨询照常')).toBeTruthy()
    expect(screen.queryByText('审核中的动态正文')).toBeNull()
    expect(screen.queryByText('已拦截的违规正文')).toBeNull()
    expect(screen.getAllByTestId('shop-posts-item').map((item) => item.dataset.postId)).toEqual([
      'mpost_20260115001',
      'mpost_20260115002',
    ])

    // 只呈现文本 / 类型 / 时间:类型取契约枚举原值,时间经共享格式化器转东八区
    expect(
      screen
        .getAllByTestId('shop-posts-item')
        .map((item) => item.querySelector('[data-post-type]')?.getAttribute('data-post-type')),
    ).toEqual(['IMAGE', 'TEXT'])
    expect(screen.getByText('IMAGE')).toBeTruthy()
    expect(screen.getByText('TEXT')).toBeTruthy()
    expect(screen.getByText('2026-01-15 09:00:00')).toBeTruthy()
    expect(screen.getByText('2026-01-15 08:30:00')).toBeTruthy()
    expect(region().querySelector('time')?.getAttribute('datetime')).toBe(
      PUBLISHED_IMAGE_POST.createdAt,
    )

    // GAP-4①:`mediaKeys` 是 OSS 对象键,取 fixture 里的键原值逐条比对(文本 + 全部属性),
    // 换 fixture 也会命中,不依赖任何固定前缀
    const mediaKeys = MIXED_POSTS.flatMap((post) => post.mediaKeys ?? [])
    expect(mediaKeys.length).toBeGreaterThan(0)
    for (const key of mediaKeys) {
      expect(regionSurface(region())).not.toContain(key)
    }

    // GAP-4③:图片判定限定在本区容器内
    expect(region().querySelectorAll('img')).toHaveLength(0)
    expect(region().querySelectorAll('a')).toHaveLength(0)
  })

  it('防御洞:二次过滤后一条不剩时落空态文案,容器节点不重建(GAP-2)', () => {
    // 先正常渲染两条已发布动态,拿到同一容器节点
    serveState(toSuccess([PUBLISHED_IMAGE_POST, PUBLISHED_TEXT_POST]))
    const rendered = view()
    const regionBefore = region()
    expect(regionBefore.dataset.state).toBe('success')
    expect(screen.getAllByTestId('shop-posts-item')).toHaveLength(2)

    // 上游漏过滤:请求成功但只有审核中 / 已拦截条目
    const retry = serveState(
      toSuccess([
        makePost({ postId: 'mpost_20260115003', content: '审核中', status: 'REVIEWING' }),
        makePost({ postId: 'mpost_20260114004', content: '已拦截', status: 'REJECTED' }),
      ]),
    )
    rendered.rerender(
      <MemoryRouter>
        <ShopPosts merchantId={MERCHANT_ID} />
      </MemoryRouter>,
    )

    // 不渲染空列表:落空态文案,且容器还是同一个节点
    expect(screen.getByTestId('shop-posts')).toBe(regionBefore)
    expect(regionBefore.dataset.state).toBe('empty')
    expect(screen.getByText('暂无店铺动态')).toBeTruthy()
    expect(screen.getByText('该商户还没有发布动态；档案信息可正常查看。')).toBeTruthy()
    expect(screen.queryAllByTestId('shop-posts-item')).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: '重新加载动态' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('边界:单条成功且 mediaKeys 为空数组,照常渲染且不出现图片(GAP-5)', () => {
    serveState(
      toSuccess([
        makePost({ postId: 'mpost_20260115009', type: 'TEXT', content: '单条动态', mediaKeys: [] }),
      ]),
    )
    view()

    expect(region().dataset.state).toBe('success')
    expect(screen.getAllByTestId('shop-posts-item')).toHaveLength(1)
    expect(screen.getByText('单条动态')).toBeTruthy()
    expect(region().querySelectorAll('img')).toHaveLength(0)
    expect(region().querySelector('[data-post-type]')?.getAttribute('data-post-type')).toBe('TEXT')
  })

  it('边界:1 万字正文完整渲染,不截断(GAP-5)', () => {
    const longContent = `长文起${'动态'.repeat(5000)}长文止`
    serveState(toSuccess([makePost({ content: longContent })]))
    view()

    const content = screen.getByTestId('shop-posts-item').querySelector('[data-slot="content"]')
    expect(content?.textContent).toBe(longContent)
    // 1 万字级正文一字不少(起点 / 终点标记都在,长度与夹具一致)
    expect(longContent.length).toBeGreaterThan(10000)
    expect(content?.textContent?.length).toBe(longContent.length)
  })

  it('边界:content 含 <script> 会被转义,不生成脚本节点(GAP-5)', () => {
    serveState(toSuccess([makePost({ content: '<script>alert("x")</script>正常正文' })]))
    view()

    expect(region().querySelectorAll('script')).toHaveLength(0)
    expect(region().textContent).toContain('<script>alert("x")</script>正常正文')
    expect(region().innerHTML).toContain('&lt;script&gt;')
    expect(screen.getAllByTestId('shop-posts-item')).toHaveLength(1)
  })

  it('边界:createdAt 非法时不崩、不渲染时间、不输出占位符「—」(GAP-5)', () => {
    serveState(
      toSuccess([
        makePost({
          postId: 'mpost_20260115010',
          content: '时间非法也照常展示',
          createdAt: '不是时间',
        }),
        makePost({ postId: 'mpost_20260115011', type: 'TEXT', content: '合法时间', createdAt: '' }),
      ]),
    )
    view()

    // 不崩:两条条目都在,正文与类型正常
    expect(screen.getAllByTestId('shop-posts-item')).toHaveLength(2)
    expect(screen.getByText('时间非法也照常展示')).toBeTruthy()
    expect(screen.getByText('合法时间')).toBeTruthy()

    // 非法 / 空时间不渲染 `<time>`,也不出现「—」占位
    expect(region().querySelectorAll('time')).toHaveLength(0)
    expect(region().textContent).not.toContain('—')
  })
})
