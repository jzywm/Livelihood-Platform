import { ROUTE_SCOPE } from '@minsheng/shared'
import { ScopeShell } from './ScopeShell'

/** MANAGE 布局(独立 chunk,路由级懒加载);角色域内的页面都在此布局的 Outlet 内渲染 */
export default function ManageLayout() {
  return <ScopeShell scope={ROUTE_SCOPE.MANAGE} />
}
