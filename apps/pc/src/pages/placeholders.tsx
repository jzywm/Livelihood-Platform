/**
 * 占位页:承载层里尚未落地的路由落点,只提供能被断言的最小可渲染骨架。
 *
 * 已迁出的页面:
 * - 根路径 / 的消费首页占位(原 ConsumerHomePage)由 `pages/HomePage.tsx` 的 G-03 首页骨架替换
 *   (add-frontend-home-page 任务 2.1,design.md D7);
 * - 登录页占位(原 LoginPage)由 `pages/LoginPage.tsx` 的 G-01 登录页替换
 *   (add-frontend-home-first-screen 任务 2.1/2.2,design.md D2/D3/D7);
 * - 角色域首页占位(原 ScopeLandingPage)与角色域子路由占位(原 ScopeSubPage)由注册表驱动:
 *   四端入口页与深层子路由一律按 `pageId` 从 `routes/pages.ts` 取组件,取不到回落到唯一占位
 *   `pages/PagePlaceholder.tsx`(refactor-multi-end-routing 任务 3.2、design.md D8),四端不各造占位。
 * 本文件只保留路由级回退、无权限、兜底与结算占位。
 *
 * 交付面收缩(trim-pc-to-delivered-scope 任务 1.5、3.1~3.3,design D2/D7/D9):
 * - 「该能力由小程序端承载」分支挂开关 `PC_CONSUMER_OFFSCOPE_ENTRIES`
 *   (features/home/offScopeEntries.ts)。关闭态下,直达注册表里 `delivery === 'out-of-scope'`
 *   的已登记路径与未登记路径**同语义**落「页面不存在」(同一个结果卡、同一个可访问名称);
 *   承载说明代码保留、开关打开即恢复,注册表数据与 `outOfScopeRoute` 一律不删(design D3);
 * - `ForbiddenPage` / `NotFoundPage` 由「section + 默认 h2 + 默认蓝链接」重做为居中结果卡
 *   (`StatusPage` = `@minsheng/ui` 的 PageLayout 窄版心 + Empty);可访问名称
 *   (`无权限态` / `页面不存在`)与既有 `data-testid`(`forbidden-back` / `out-of-scope-notice`)逐字保留;
 * - `RouteFallback` 由纯文本改为 `@minsheng/ui` 的 `Skeleton` 骨架件:外层保留 `role="status"`
 *   作定位锚点并给出可访问名称,卡片形态与最终内容同构、行数固定。
 */
import { Link, useLocation } from 'react-router-dom'
import type { CSSProperties, ReactNode } from 'react'
import { Empty, PageLayout, Skeleton, designTokens } from '@minsheng/ui'
import { CONSUMER_HOME_PATH } from '../routes/paths'
import { PC_CONSUMER_OFFSCOPE_ENTRIES } from '../features/home/offScopeEntries'
import { outOfScopeRoute } from '../routes/registry'

/** 占位页等非状态页共用的最小盒式留白(留白取令牌,字体族取令牌,不写系统字体栈) */
const box = { padding: designTokens.space['4'], fontFamily: designTokens.fontFamily.sans }

/**
 * 异常页(无权限 / 页面不存在)的居中结果卡 —— tasks 3.1 / 3.2,design D9。
 *
 * 三件事:
 * 1. 版心与居中交给 `@minsheng/ui` 的 `PageLayout`(窄档 440 + `marginInline: auto`),
 *    页面不自写宽度常量(spec「页面内不再出现版心常量」);
 * 2. 状态内容(说明 + 可选动作)交给 `Empty`,不再用默认 h2 / 默认蓝链接拼一份;
 * 3. 卡面颜色 / 圆角 / 阴影 / 留白一律取令牌,不写裸色值。
 *
 * 保留面:外层 `aria-label` 与内部 `data-testid` 由调用方逐字传入(`无权限态` / `页面不存在`),
 * 既有断言不受重做影响(access.test / RequireAuth.test / router.test / placeholders.test)。
 */
const STATUS_PAGE_STYLE: CSSProperties = {
  paddingBlock: designTokens.space['12'],
  paddingInline: designTokens.space['4'],
  fontFamily: designTokens.fontFamily.sans,
}

/** 卡面:白底 + 大圆角 + 一级阴影 + 令牌内留白(设计令牌 §4.1 e1 档) */
const RESULT_CARD_STYLE: CSSProperties = {
  padding: designTokens.space['8'],
  borderRadius: designTokens.radius.lg,
  background: designTokens.color.bgContainer,
  boxShadow: designTokens.shadow.e1,
}

export interface StatusPageProps {
  /** 外层 region 的可访问名称(逐字保留:`无权限态` / `页面不存在` / `由小程序端承载`) */
  readonly label: string
  /** 页面标题,由 PageLayout 渲染为唯一 h1 */
  readonly title: string
  /** Empty 的说明区(为什么是这个状态) */
  readonly description: ReactNode
  /** Empty 的引导动作(返回 / 求助入口) */
  readonly action?: ReactNode
  /** 外层结构定位标识(承载说明分支沿用 `out-of-scope-notice`) */
  readonly sectionTestId?: string
}

/** 异常页结果卡:外层 region + 窄版心 + Empty 卡面 */
export function StatusPage({
  label,
  title,
  description,
  action,
  sectionTestId,
}: StatusPageProps) {
  return (
    <section aria-label={label} data-testid={sectionTestId} style={STATUS_PAGE_STYLE}>
      <PageLayout width="narrow" title={title} testId="status-page">
        <div style={RESULT_CARD_STYLE}>
          <Empty description={description} action={action} />
        </div>
      </PageLayout>
    </section>
  )
}

/**
 * 可播报的加载文案:沿用重做前的既有文案,读屏行为不因换件而变。
 */
const ROUTE_FALLBACK_LABEL = '页面加载中…'

/**
 * 回退骨架的卡片行数:固定值(不随机、不随视口变化)。
 *
 * 取值依据:懒加载回退覆盖所有路由 chunk,绝大多数是「列表 / 卡片型内容区」;取 `Skeleton`
 * 缺省行数 3 作为最小合理值——只占首屏一屏以内,内容到达时不产生大幅位移,也不假装知道
 * 具体页面的真实行数(那要逐页配置,与「一个全站回退」的口径冲突)。
 */
const ROUTE_FALLBACK_CARD_ROWS = 3

/**
 * 路由级懒加载回退:由纯文本改为 `@minsheng/ui` 的 `Skeleton`(卡片形态)。
 *
 * - 外层保留 `role="status"` 作为测试与读屏的定位锚点,并用 `aria-label` 给出可访问名称
 *   (`role="status"` 的 accessible name 只来自 author,不从内容推导,故必须显式给);
 * - 骨架自身的 `role="status"` 对读屏隐藏(`aria-hidden` 包裹):状态语义由外层唯一提供,
 *   避免嵌套 live region 重复播报;视觉占位不受影响;
 * - 与最终内容同构:卡片形态 = 头像块 + 文本行 + 媒体块,行数固定为 3。
 */
export function RouteFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={ROUTE_FALLBACK_LABEL}
      data-testid="route-fallback"
      style={box}
    >
      <div aria-hidden="true">
        <Skeleton
          shape="cards"
          rows={ROUTE_FALLBACK_CARD_ROWS}
          label={ROUTE_FALLBACK_LABEL}
          testId="route-fallback-skeleton"
        />
      </div>
    </div>
  )
}

/**
 * 无权限态:已登录但角色不属于该能力域。
 *
 * spec「无权限态与数据级越权分层」(`specs/platform-frontend-routing/spec.md:100/102`)要求:
 * 路由级拒绝 MUST 呈现明确状态、MUST 给出返回或求助入口、MUST NOT 呈现为空白。
 * 返回目标是消费端根命名空间(IA:84-91 的 `/`),由 `CONSUMER_HOME_PATH` 统一口径,不写字面量。
 *
 * trim-pc-to-delivered-scope 任务 3.1(design D9):由「section + 默认 h2 + 默认蓝链接」重做为
 * 居中结果卡;`aria-label="无权限态"`、`data-testid="forbidden-back"` 与标题文案逐字保留,
 * 故 access.test / RequireAuth.test 的既有断言零改写仍通过。
 */
export function ForbiddenPage() {
  return (
    <StatusPage
      label="无权限态"
      title="无权限"
      description="当前账号没有该工作台的权限,请切换工作台或联系管理员。"
      action={
        <Link to={CONSUMER_HOME_PATH} data-testid="forbidden-back">
          返回首页
        </Link>
      }
    />
  )
}

/**
 * 兜底:未匹配任何路由。
 *
 * 两种「落空」的呈现(trim-pc-to-delivered-scope 任务 1.5 之后):
 * - 开关关闭(现值):**所有**落空同语义 —— 已登记的非 PC 承载路径与未登记路径都落「页面不存在」,
 *   承载说明分支不执行(它只由开关打开时重新生效),因此两条路径的 DOM、可访问名称完全一致;
 * - 开关打开:恢复原口径 —— 命中注册表里 `delivery === 'out-of-scope'` 的**已登记**路径时
 *   呈现承载说明 + 返回入口;其余仍为「页面不存在」。判定只认 `outOfScopeRoute(path)` 的精确命中,
 *   MUST NOT 把「所有未知路径」都当小程序承载(design.md Risks 第 3 条)。
 *
 * 注册表 92 条与非 PC 承载判定数据**保留不删**(design D3):开关只切断消费面(路由树 / 侧栏 /
 * 首页 / 兜底页),不删除 `outOfScopeRoute` 本身。403 / 无权限不归本页(`ForbiddenPage`),两种语义不混。
 *
 * trim-pc-to-delivered-scope 任务 3.2(design D9):结果页与无权限态共用同一张居中结果卡
 * (`StatusPage` = PageLayout 窄版心 + Empty);「页面不存在」标题、说明文案与可访问名称逐字保留,
 * 只把默认 h2 / 默认蓝链接换成结果卡,故 router.test 与 placeholders.test 的语义断言不变。
 */
export function NotFoundPage() {
  const { pathname } = useLocation()
  // 关闭态不查询注册表:与未登记路径走完全相同的分支(同语义的硬保证)
  const outOfScope = PC_CONSUMER_OFFSCOPE_ENTRIES ? outOfScopeRoute(pathname) : undefined
  if (outOfScope !== undefined) {
    // 恢复态(开关打开):承载说明分支保留代码,呈现成与 404 同款的结果卡
    return (
      <StatusPage
        label="由小程序端承载"
        title="该能力由小程序端承载"
        description={`${outOfScope.name} 不在 PC 交付面内，请在微信小程序中使用`}
        action={
          <Link to={CONSUMER_HOME_PATH} data-testid="out-of-scope-back">
            返回工作台
          </Link>
        }
        sectionTestId="out-of-scope-notice"
      />
    )
  }
  return (
    <StatusPage
      label="页面不存在"
      title="页面不存在"
      description="请检查地址,或从顶部切换到对应工作台。"
      sectionTestId="not-found-page"
    />
  )
}

/** 结算页:未登录访问时应被守卫拦截到登录页 */
export function CheckoutPage() {
  return (
    <section aria-label="结算页" style={box}>
      <h2>结算 · /orders</h2>
      <p>结算占位(pageflow-key-paths.json:52 的 checkout 节点)。</p>
    </section>
  )
}
