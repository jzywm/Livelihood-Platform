/**
 * @minsheng/ui 主入口(tasks 2.4 / spec「组件库与主题的唯一入口」)。
 *
 * 两件事:
 * 1. `UiThemeProvider` 是令牌的唯一注入点 —— 依据 `apps/docs/02-设计令牌.md:134`,AntD 5 只在此处经
 *    `ConfigProvider.token` 接入设计令牌;页面 MUST NOT 自行包 ConfigProvider、MUST NOT 直连 antd
 *    (`apps/docs/03-组件与交互规范.md:7`,tasks 2.5 会把该禁令升级为 lint 规则)。
 * 2. 再导出令牌、基础组件与七类外壳容器(tasks 1.10 齐位),业务页面只从本包取组件。
 *
 * 图表不在本入口:见子入口 `@minsheng/ui/charts`(`./charts/index.ts`)。原因见该文件的说明——
 * `./charts/echarts` 顶层有 `use([...])`/`registerTheme(...)` 注册副作用,若从主入口再导出,
 * 任何 eager 引用主入口的地方(例如应用根挂载 `UiThemeProvider`)都会把 echarts 拖进首屏 chunk。
 */
import { App, ConfigProvider, theme } from 'antd'
import type { GlobalToken } from 'antd'
import type { ReactNode } from 'react'
import { antdTheme } from './tokens/tokens'
// 副作用 import 生成物:令 CSS 变量随本包一起进入构建产物,供非 antd 的自定义样式消费;
// 数值仍只来自 tokens.ts(本文件由 pnpm --filter @minsheng/ui gen:tokens 生成,禁止手改)
import './tokens/tokens.css'

export interface UiThemeProviderProps {
  children: ReactNode
}

/** 令牌单一注入点:数值全部来自 tokens.ts,本组件不持有任何字面色值 */
export function UiThemeProvider({ children }: UiThemeProviderProps) {
  return (
    <ConfigProvider theme={antdTheme}>
      {/* antd App 容器(tasks 1.8 / design.md D4):为 useFeedback() 提供 message / notification
          上下文实例,实例消费 ConfigProvider 主题;代价是子树多一层 .ant-app div,子节点照常可查 */}
      <App>{children}</App>
    </ConfigProvider>
  )
}

export * from './tokens/tokens'
// 表格二次封装(03 §2.3):保留 `Table` 原签名;`TableColumn`(底层列类型)随本文件一并再导出,
// 它是 design.md D1 的逃生舱——个别需要底层列能力的页面可显式取用,新页面的主路径是下面的列 DSL。
export * from './components/Table'
// 列 DSL 与五个列工厂(spec「列以自有语义描述」「金额列右对齐且空值占位」,tasks 1.1 / 1.2 / design.md D1、D6):
// 页面只声明 `key` / `title` / `width` / `align` / `numeric` / `sortable` / `render`;`toAntdColumns` 是
// 到 antd 列的唯一映射,`sortable` 只映射 `sorter: true`(design.md D2:排序只表态,参数交服务端),
// 文本/状态占位符 `TEXT_PLACEHOLDER` 与五个工厂同源导出。
export * from './components/columns'
// 后台数据表格组合件(tasks 2.1~2.4):工具栏 / 批量选择 / 空态 / 分页 / 加载骨架 / 行点击详情六个槽位;
// 只接窄列 `DataColumn`,不包四态(design.md D3),排序只经 `onSortChange` 交给服务端并入查询参数(D2)。
export * from './components/DataTable'
// 表单封装(tasks 3.1 / design.md D5):写操作强制经意图层——`intentKey` 由调用方给出,
// `onFinish(values, { intentKey })` 的第二参数携带本次提交的键;缺键直接失败,组件内不补键。
export * from './components/Form'
export * from './components/Modal'
export * from './components/Empty'
export * from './components/Spin'
export * from './components/Pagination'
// 骨架屏(tasks 3.3):四态容器的加载态与最终内容同构,加载态 MUST NOT 用整页转圈(spec「每个数据区域覆盖四态」)
export * from './components/Skeleton'
// 状态徽标与状态时间轴(tasks 6.1):供「主入口唯一取组件」口径复用,图表仍不走本入口
export * from './components/StatusBadge'
export * from './components/Timeline'
// 轻提示 / 通知出口(tasks 1.8):依赖上方 App 容器;D4 红线——业务侧经 useFeedback 取实例,禁止静态方法
export * from './components/Feedback'
// 页面容器(tasks 1.10):页头标题 + 面包屑 + 唯一 primary 操作槽 + 内容区,外壳装配的页面底座
export * from './components/PageContainer'
// 应用顶栏(tasks 1.10):Logo / 场景切换 / 全局搜索 / 扫码 / 费率公示 / 消息 / 个人中心七槽位
export * from './components/AppHeader'
// 侧栏导航(tasks 1.10):白话分组 + 选中态令牌化 + 折叠态,数据与跳转全受控
export * from './components/SideNav'
// 后台外壳(tasks 2.3 / design.md D9-1):页面层禁直连 antd,`Layout/Sider/Content` 的装配
// 下沉到本包——顶栏/侧栏/内容三槽 + 受控折叠,折叠入口是 Sider 原生 trigger
export * from './components/AppShell'
// 抽屉(tasks 1.10):右侧滑出,宽度与圆角取令牌,受控开合且 Esc 可关
export * from './components/Drawer'
// 危险操作确认(tasks 1.10):影响说明必填,点遮罩不生效,等待期禁用重复提交
export * from './components/DangerConfirm'
// 上传(tasks 1.10):受控——文件选择交给调用方,进度与失败可重试,核验状态三档,无内建请求
export * from './components/Upload'
// 页面版式(tasks 3.2):版心两档 + 页头 h1 + 区块 h2 节奏,新页面默认就有版式,页面不再自写内容
// 最大宽度与区块标题样式;与上面的 PageContainer 分工见 design.md D7——要页头操作槽 / 面包屑
// 的页面用 PageContainer,只要纯版式的页面用本件(本行同时带出区块标题件 SectionTitle)
export * from './components/PageLayout'
// 图标层(tasks 2.4):业务语义具名图标的唯一来源——状态 5 档 + 核验 3 档,页面 MUST NOT 自建图标集
export * from './icons'
// 基础图标(tasks 2.2):24×24 网格 / 20·16 两档尺寸 / 五档语义色的通用图标组件——与上一行合起来
// 才是「图标经统一组件取用」的完整出口:页面取图标只能走本包,MUST NOT 内联 <path d="…">
export * from './components/Icon'
// 筛选条(tasks 2.4):按列定义生成受控筛选控件,页面禁直连组件库时筛选的唯一出口
export * from './components/FilterBar'
// 批量动作条(tasks 2.4):随选中项出现,动作与禁用态受控,未选中不占布局
export * from './components/BatchActionBar'
// 金额列入口(tasks 1.3 / design.md D6):`./components/amountColumn` 对 `./columns` 的
// `createAmountColumn` 是纯再导出(实现与类型同源),故这里只做显式具名导出、不再用星号——
// 同一份实现只保留一个来源,避免与上面的 `columns` 星号导出形成两处口径。
export { createAmountColumn } from './components/amountColumn'
export type { AmountColumnOptions } from './components/amountColumn'
// 档案卡(tasks 2.4):分区按传入顺序聚合展示,不取数、不判权限,单分区空态原位呈现
export * from './components/ArchiveCard'
// 公示对照表(tasks 2.4):标准值 / 实际值 / 差异三档并排对照,不自行脱敏、不判授权
export * from './components/DisclosureTable'
// 看板指标卡(tasks 2.4):指标名 / 值 / 单位 / 副信息 / 趋势五个槽位,可选槽位缺省即不渲染
export * from './components/KpiCard'
// 实体卡片底座(tasks 3.4):头像 / 标题 / 标签行 / 副信息 / 操作区五槽位,只提供结构,不内建业务字段与跳转
export * from './components/EntityCard'
// 信用分档位映射(tasks 3.5):档位键 → 语义色档 + 具名图标的唯一映射(spec「分档只有一处来源」)
export * from './components/creditTone'
// 榜单列表(tasks 3.2 收口):条目行结构收敛为公共件,页面层不再自拼行 DOM
export * from './components/RankList'
// 信用分展示(tasks 3.3 收口):分数 + 档位一体呈现,免去各页各写一份徽标样式
export * from './components/CreditScore'

/**
 * 主题令牌读取出口(tasks 3.5,spec「红黑榜按分档语义呈现且分档只有一处来源」)。
 *
 * 页面层被禁直连 antd(`eslint.config.mjs` 的 `no-restricted-imports`),而 `creditToneColor`
 * 这类「语义色档 → 令牌色」的公共映射需要 `GlobalToken`;故令牌只经本 hook 取,
 * 数值仍只来自 `tokens.ts`,并由唯一注入点 `UiThemeProvider` 决定。
 */
export function useThemeToken(): GlobalToken {
  return theme.useToken().token
}
