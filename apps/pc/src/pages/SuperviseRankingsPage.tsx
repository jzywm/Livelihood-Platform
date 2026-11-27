/**
 * 监管端红黑榜公示查询页(R-22,路由 `/supervise/rankings`
 * · openspec/changes/add-supervise-pages tasks 4.1 / 4.2)。
 *
 * 本文件只做两件事:给出注册表要挂载的页面本体,以及把监管端的包装交给
 * `features/supervise/rankings`(父 agent 裁决 1):
 * - 只读榜单形态、标题文案「红黑榜公示查询」、地址栏同步全部在
 *   `SuperviseRankingsView` 里,且榜单呈现原样复用 `features/rankings`(design D3);
 * - 页面本体不持筛选 / 页码状态、不取数、不写角色判断:URL 是唯一事实源(tasks 4.2)。
 *
 * 页面注册与路由接线归 G6,数据级受限表达归 G5:本文件不改 `routes/**`、
 * 不改 `placeholders.tsx`、不改 `layouts/**`,也不引入任何写操作入口(4.1)。
 */
import { SuperviseRankingsView } from '../features/supervise/rankings/SuperviseRankingsView'

/** 监管端红黑榜公示查询页:页面本体即监管端视图(无额外状态与副作用) */
export function SuperviseRankingsPage() {
  return <SuperviseRankingsView />
}

export default SuperviseRankingsPage