import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Empty, Skeleton } from '@minsheng/ui'
import type { SkeletonProps } from '@minsheng/ui'
import type { ApiError, ApiErrorKind, RequestState } from '@minsheng/api-client'

/**
 * 四态容器(tasks 3.3,spec「每个数据区域覆盖四态」)。
 *
 * 入参的 `state` 一律是 `@minsheng/api-client` 的 `RequestState`——本组件不定义第二套状态类型;
 * 页面只负责取数(经 request())与「成功时长什么样」,四种非成功态在此统一表达:
 * - loading:与最终内容同构的骨架屏(非整页转圈),内容到达不位移;
 * - empty:可理解的空态 + 引导动作;
 * - error:失败原因 + 重试动作;
 * - forbidden:无权限说明 + 返回/求助入口,不空白、不弹窗、不按有权限渲染。
 *
 * tasks 2.4:forbidden 态改用 ui Empty 容器呈现(入参不变)。
 *
 * add-shared-page-kit G1(1.1~1.3):
 * - `RegionShape` 改为判别联合:表格(缺省)与卡片网格两种骨架形态;
 * - 空态 / 错误态标题与说明改为可替换槽位,缺省文案与行为不变;
 * - 对象不存在(业务码 `3006` / HTTP 404)以独立的「不存在」表达呈现,不混入空态或通用错误态。
 */

/**
 * 表格形态的骨架形状=`Skeleton` 的表格入参(字段来源仍是 `SkeletonProps`,不另立一套)。
 * `shape` 缺省即表格:既有调用(`RedBlackCard` / `RecommendedShopsCard` / `RecommendedProducts` /
 * `TrustedSuppliersCard` 等)只传 `rows/columns/header/height`,零改动。
 */
export type RegionTableShape = Pick<SkeletonProps, 'rows' | 'columns' | 'height' | 'header'> & {
  shape?: 'table'
}

/**
 * 卡片网格形态的骨架形状(1.1):
 * - `count`:骨架卡片数,必须与成功态卡片数一致;
 * - `withAvatar` / `withMedia`:成功态卡片是否含头像块 / 商品(媒体)占位块。
 *
 * 实现约束:卡片骨架一律复用 `Skeleton` 的 cards 形态与其卡片度量常量
 * (`CARD_SKELETON_METRICS`:头像 42、文本行 13、商品占位 56),不在此另写第二份卡片骨架
 * (spec「同一展示件不得出现第二套实现」,`Skeleton` 的 cards 形态本来就是该展示件的唯一实现)。
 *
 * 生效范围:`Skeleton` 的 cards 形态固定渲染「头像块 + 文本行 + 商品占位块」,没有裁剪任一
 * 占位块的入参;`withAvatar` / `withMedia` 是本变更冻结的**声明位**(默认 `true`),让三页在
 * 调用处写清成功态卡片形态。要真正按 `false` 裁剪占位块,需扩展 `packages/ui` 的 `Skeleton`,
 * 而 `packages/**` 不在本组写域,故不在容器内自绘骨架绕过——已作为文档缺口报给父 agent。
 */
export interface RegionCardsShape {
  shape: 'cards'
  /** 骨架卡片数:与成功态卡片数一致 */
  count: number
  /** 成功态卡片是否含头像块(默认 `true`;裁剪占位块需扩展 `Skeleton`,见上) */
  withAvatar?: boolean
  /** 成功态卡片是否含商品(媒体)占位块(默认 `true`;裁剪占位块需扩展 `Skeleton`,见上) */
  withMedia?: boolean
}

/**
 * 数据区域的骨架形状:判别联合——不传 `shape`(或 `shape: 'table'`)按表格处理,
 * `shape: 'cards'` 按卡片网格处理。用判别联合而不是平铺字段,是为了在类型上排除
 * 「表格 + count」「卡片 + columns」这类非法组合(design.md D1)。
 */
export type RegionShape = RegionTableShape | RegionCardsShape

export interface DataStateBoundaryProps<T> {
  /** 来自 @minsheng/api-client 的请求态 */
  state: RequestState<T>
  /** 成功态渲染:拿到数据 */
  children: (data: T) => ReactNode
  /** 区域名:作为可访问名称,供断言与读屏定位 */
  label: string
  /** 骨架形状:与成功态内容同构(表格行/列/行高/表头,或卡片数/头像/媒体占位) */
  shape?: RegionShape
  /** 重试动作(错误态按钮与缺省空态按钮共用) */
  onRetry?: () => void
  /** 空态标题槽位(1.2):页面业务标题;缺省不渲染标题,保持既有空态结构 */
  emptyTitle?: ReactNode
  /** 空态说明槽位(1.2):页面业务说明;缺省「该区域暂无数据」 */
  emptyDescription?: ReactNode
  /** 空态引导动作,缺省用 onRetry 的「重新加载」 */
  emptyAction?: ReactNode
  /** 错误态标题槽位(1.2):页面业务标题;缺省「加载失败」,只替换标题、不动 kind 提示与 traceId */
  errorTitle?: ReactNode
  /**
   * 对象不存在谓词(1.3):缺省判据为 `error.code === 3006 || error.status === 404`;
   * 只在 `status === 'error'` 时判定,不吞 401 / 403 / 5xx。业务码特殊时可由页面覆盖。
   */
  isNotFound?: (error: ApiError) => boolean
  /** 不存在态标题槽位(1.3),缺省「对象不存在」 */
  notFoundTitle?: ReactNode
  /** 不存在态说明槽位(1.3),缺省取 `error.message`(服务端给出的原因,不自拟文案) */
  notFoundDescription?: ReactNode
  /** 不存在态动作槽位(1.3):缺省与 forbidden 一样给返回入口 */
  notFoundAction?: ReactNode
  /** 无权限态的求助入口,缺省「返回工作台」 */
  forbiddenAction?: ReactNode
  /** 区域结构标识,断言据此取同一容器(切换状态时容器不换,保证已渲染元素不位移) */
  testId?: string
}

/** 错误态的可行动作:按 ApiError.kind 给出用户能照着做的下一步 */
const FAILURE_HINT: Record<ApiErrorKind, string> = {
  network: '网络异常,请检查网络后重试',
  timeout: '请求超时,请稍后重试',
  http: '服务暂时不可用,请稍后重试',
  unauthenticated: '登录状态已失效,请重新登录',
  forbidden: '当前账号无权访问该数据',
  business: '请求未完成,请稍后重试',
  'mfa-required': '该操作需二次验证,请完成验证后重试',
  'rate-limited': '操作过于频繁,请稍后再试',
  'idempotency-conflict': '该笔操作已提交过,请勿重复提交',
}

const DEFAULT_FORBIDDEN = '无权限访问该数据,请联系管理员开通或返回工作台'
/** 空态缺省说明(1.2):既有断言依赖此文案,不得改动 */
const DEFAULT_EMPTY_DESCRIPTION = '该区域暂无数据'
/** 错误态缺省标题(1.2):既有断言依赖此文案,不得改动 */
const DEFAULT_ERROR_TITLE = '加载失败'
/** 不存在态缺省标题(1.3):spec「对象不存在不混入空态」要求独立的「不存在」表达 */
const DEFAULT_NOT_FOUND_TITLE = '对象不存在'

/**
 * 对象不存在的缺省判据(1.3):业务码 `3006`(资源不存在,见 acc openapi 3006 段)
 * 或 HTTP 404。调用方可用 `isNotFound` 覆盖,例如后端改用别的业务码。
 */
const DEFAULT_IS_NOT_FOUND = (error: ApiError): boolean => error.code === 3006 || error.status === 404

export function DataStateBoundary<T>({
  state,
  children,
  label,
  shape,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyAction,
  errorTitle,
  isNotFound,
  notFoundTitle,
  notFoundDescription,
  notFoundAction,
  forbiddenAction,
  testId = 'data-region',
}: DataStateBoundaryProps<T>) {
  const retryButton = onRetry ? (
    <button type="button" onClick={onRetry}>
      重试
    </button>
  ) : null

  // 1.3:不存在态只在 error 上派生(不新增 RequestState 状态,也不碰 packages/api-client),
  // 401(unauthenticated)/ 403(forbidden 态)/ 5xx 不命中缺省判据,仍走各自的原有表达。
  const notFound = state.status === 'error' && (isNotFound ?? DEFAULT_IS_NOT_FOUND)(state.error)

  const body = (() => {
    switch (state.status) {
      case 'loading': {
        const skeletonTestId = `${testId}-skeleton`
        if (shape?.shape === 'cards') {
          // 1.1:卡片网格骨架交给 Skeleton 的 cards 形态(同一展示件只有一处实现),
          // 卡片数即 count;每卡子块(头像 / 文本行 / 商品占位)与尺寸全部由 Skeleton 与其
          // CARD_SKELETON_METRICS 决定,容器不另写尺寸字面量。
          return <Skeleton shape="cards" rows={shape.count} testId={skeletonTestId} />
        }
        // 不传 shape(或 shape: 'table')时与既有实现完全一致:只透传表格四件入参
        return <Skeleton {...shape} testId={skeletonTestId} />
      }
      case 'empty': {
        // 1.2:说明与动作分属两个槽位,同一句话不会同时出现在两处;
        // 页面给了业务标题/说明时不再补通用占位文案(emptyTitle 缺省不渲染,保持既有空态结构)。
        const customDescription = emptyTitle !== undefined || emptyDescription !== undefined
        return (
          <Empty
            description={
              customDescription ? (
                <>
                  {emptyTitle === undefined ? null : <h3>{emptyTitle}</h3>}
                  {emptyDescription === undefined ? null : <p>{emptyDescription}</p>}
                </>
              ) : (
                DEFAULT_EMPTY_DESCRIPTION
              )
            }
            action={
              emptyAction ?? (
                <button type="button" onClick={onRetry}>
                  重新加载
                </button>
              )
            }
          />
        )
      }
      case 'error': {
        if (notFound) {
          // 1.3:独立的「不存在」表达(结构对齐 forbidden 的 Empty 容器):
          // 不给重试、不落空态、不混入通用错误提示;缺省动作给返回入口。
          return (
            <Empty
              description={
                <>
                  <h3>{notFoundTitle ?? DEFAULT_NOT_FOUND_TITLE}</h3>
                  <p>{notFoundDescription ?? state.error.message}</p>
                </>
              }
              action={notFoundAction ?? <Link to="/">返回工作台</Link>}
            />
          )
        }
        const hint = FAILURE_HINT[state.error.kind]
        return (
          <div role="alert">
            <h3>{errorTitle ?? DEFAULT_ERROR_TITLE}</h3>
            <p>{state.error.message}</p>
            {hint === state.error.message ? null : <p>{hint}</p>}
            {state.error.traceId === undefined ? null : <p>链路追踪:{state.error.traceId}</p>}
            {retryButton}
          </div>
        )
      }
      case 'forbidden':
        return (
          // tasks 2.4:改用 ui Empty 容器呈现,h3/p 与入口 link 原样进可访问树(入参不变)
          <Empty
            description={
              <>
                <h3>无权限</h3>
                <p>{state.message || DEFAULT_FORBIDDEN}</p>
              </>
            }
            action={forbiddenAction ?? <Link to="/">返回工作台</Link>}
          />
        )
      case 'success':
        return children(state.data)
    }
  })()

  return (
    <section
      aria-label={label}
      data-testid={testId}
      data-state={state.status}
      // 1.3 的断言口径:状态仍是 error(RequestState 不变),不存在态另给一个只读标记
      data-not-found={notFound ? 'true' : undefined}
    >
      {body}
    </section>
  )
}

export default DataStateBoundary