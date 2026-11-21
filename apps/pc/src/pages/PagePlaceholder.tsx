import { designTokens } from '@minsheng/ui'
import type { RouteEntry } from '../routes/registry'

/**
 * 统一占位页（design.md D8）：注册表中已登记、但组件尚未交付的页面由本组件承接。
 *
 * 为什么需要它：IA §3 已定档这些路径（如 S-19 `/suppliers/:id`），只登记不渲染时会被现网页面真实跳转，
 * 用户看到的是全站兜底页「页面不存在」——那是「没有这条路」，而不是「还没做」。占位页把两者区分开，
 * 并让 `milestone`（交付阶段）对外可见。
 *
 * 唯一一份：四端不各造占位，路由生成侧按 `pageId` 取不到组件时一律回到这里（tasks 2.5、3.2）；
 * 不复用 `ForbiddenPage`（无权限是另一种语义）与 `NotFoundPage`（不存在是另一种语义）。
 */
// 字体族取令牌(`designTokens.fontFamily.sans`),占位页不再自写系统字体栈
const box = { padding: 16, fontFamily: designTokens.fontFamily.sans }

export function PagePlaceholder({ entry }: { entry: RouteEntry }) {
  return (
    <section aria-label="页面占位" data-testid="page-placeholder" style={box}>
      <h2>{`${entry.pageId} ${entry.name}`}</h2>
      <p data-testid="page-placeholder-milestone">{`里程碑：${entry.milestone}`}</p>
      <p>
        本页尚未交付：该页面已在路由注册表中登记，页面本体由所属变更交付；此处只提供路由落点，
        避免落到全站兜底页。
      </p>
    </section>
  )
}