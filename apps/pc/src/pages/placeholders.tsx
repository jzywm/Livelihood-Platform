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
 * 兜底页(G2 任务 2.2)读注册表:命中非 PC 承载的已登记路径时呈现承载说明,其余仍为「页面不存在」。
 */
import { Link, useLocation } from 'react-router-dom'
import { designTokens } from '@minsheng/ui'
import { CONSUMER_HOME_PATH } from '../routes/paths'
import { outOfScopeRoute } from '../routes/registry'

// 字体族取令牌(`designTokens.fontFamily.sans`),占位页不再自写系统字体栈
const box = { padding: 16, fontFamily: designTokens.fontFamily.sans }

/** 路由级懒加载的 Suspense 回退 */
export function RouteFallback() {
  return (
    <p role="status" style={box}>
      页面加载中…
    </p>
  )
}

/**
 * 无权限态:已登录但角色不属于该能力域。
 *
 * spec「无权限态与数据级越权分层」(`specs/platform-frontend-routing/spec.md:100/102`)要求:
 * 路由级拒绝 MUST 呈现明确状态、MUST 给出返回或求助入口、MUST NOT 呈现为空白。
 * 返回目标是消费端根命名空间(IA:84-91 的 `/`),由 `CONSUMER_HOME_PATH` 统一口径,不写字面量。
 */
export function ForbiddenPage() {
  return (
    <section aria-label="无权限态" style={box}>
      <h2>无权限</h2>
      <p>当前账号没有该工作台的权限,请切换工作台或联系管理员。</p>
      <Link to={CONSUMER_HOME_PATH} data-testid="forbidden-back">
        返回首页
      </Link>
    </section>
  )
}

/**
 * 兜底:未匹配任何路由。
 *
 * 两种「落空」分开呈现(spec「非 PC 承载路径呈现承载说明」、design.md D2):
 * - 命中注册表里 `delivery === 'out-of-scope'` 的**已登记**路径 → 承载说明 + 返回入口。
 *   这类条目不进路由树(2.1),所以只能在兜底页识别;
 * - 其余一律维持「页面不存在」——判定只认 `outOfScopeRoute(path)` 的精确命中,
 *   MUST NOT 把「所有未知路径」都当小程序承载(design.md Risks 第 3 条)。
 *
 * 403 / 无权限不归本页(`ForbiddenPage`),两种语义不混。
 */
export function NotFoundPage() {
  const { pathname } = useLocation()
  const outOfScope = outOfScopeRoute(pathname)
  if (outOfScope !== undefined) {
    return (
      <section aria-label="由小程序端承载" data-testid="out-of-scope-notice" style={box}>
        <h2>该能力由小程序端承载</h2>
        <p>{outOfScope.name} 不在 PC 交付面内，请在微信小程序中使用</p>
        <Link to={CONSUMER_HOME_PATH} data-testid="out-of-scope-back">
          返回工作台
        </Link>
      </section>
    )
  }
  return (
    <section aria-label="页面不存在" style={box}>
      <h2>页面不存在</h2>
      <p>请检查地址,或从顶部切换到对应工作台。</p>
    </section>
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
