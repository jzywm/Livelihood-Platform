import { Outlet } from 'react-router-dom'
import type { RouteScope } from '@minsheng/shared'
import { SCOPE_LABEL } from '../routes/paths'

/**
 * 角色域共享外壳(tasks 2.3):四个前缀布局收敛到此,各自只保留前缀标识与内容出口。
 * h2 文案逐字保持「{前缀中文名}布局」——router.test 的首屏判据依赖该 heading。
 */
export function ScopeShell({ scope }: { scope: RouteScope }) {
  return (
    <section aria-label={`${SCOPE_LABEL[scope]}布局`}>
      <h2>{SCOPE_LABEL[scope]}布局</h2>
      <Outlet />
    </section>
  )
}
