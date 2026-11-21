/**
 * 放心供应商卡(任务 4.3,openspec 变更 add-frontend-home-page ·
 * spec Requirement「优质小店榜单透明展示」)。
 *
 * 职责与口径:
 * - 四态:照 features/home/RecommendedShopsCard 样板,`useApiQuery` +
 *   `DataStateBoundary` 统一表达加载 / 空 / 错误 / 无权限(四态设计说明 §6「数据区独立组件」;
 *   03-组件与交互规范 §4 四态 MUST);本组件只负责取数接入与「成功态长什么样」。
 * - 数据源:TRACE-02 `GET /trace/suppliers?trustedOnly=true`(口径 P-10 后端未实现,
 *   缺省 load 经 `data/trustedSuppliers.ts` 注入层:dev 态契约形状占位、生产态真实请求;
 *   后端交付后页面结构不变,design.md D3)。
 * - 仅渲染契约字段:`name`(契约侧脱敏)/ `category` / `creditScore` / `trusted` /
 *   `reviewRate`;契约**无位置/距离字段**,卡片 MUST NOT 出现 km / 距离(用户裁决 #3)。
 * - 非竞价(P-01):卡头说明「动态授予」,带「放心供应商」标识;不做竞价排序、不带位次痕迹。
 * - 跳转(用户裁决 #5 / 口径 P-13):目标页 S-19 `/suppliers/:id` 属 M2、尚未交付,
 *   跳转逻辑先行实现;每条目独立 Link 跳自己的供应商主页(见下方取舍说明)。
 * - tasks 3.5:卡片外壳收敛到公共层 `@minsheng/ui` 的 `EntityCard`(标题 / 操作区 / 副信息三槽),
 *   对外入参(`load`)与 `home-*` 断言不变;分档来源收敛为 shared 的 `getCreditTier` +
 *   ui 的 `creditToneColor`。
 */
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { EntityCard, designTokens, useThemeToken } from '@minsheng/ui'
import { DataStateBoundary } from '../../components/DataStateBoundary'
import { queryKeys, useApiQuery, withQueryParams } from '../../query'
import { fetchTrustedSuppliers } from './data/trustedSuppliers'
import type { TrustedSupplierItem } from './data/trustedSuppliers'
import { creditBand } from './creditTone'
import type { CreditBand } from './creditTone'

export interface TrustedSuppliersCardProps {
  /** 取数函数(注入层):缺省走 dev 占位 / 生产真实请求;测试注入以分别驱动四态 */
  load?: () => Promise<TrustedSupplierItem[]>
}

/**
 * 供应商列表页 S-??(卡头「查看全部」目标):TRACE-02 的列表页,当前路由未注册。
 * 口径 P-13:目标页与路由注册表未交付,先以路径字面量落地跳转逻辑,交付后收敛为路由常量。
 */
const SUPPLIER_LIST_PATH = '/suppliers'

/**
 * 条目跳转目标:S-19 供应商主页(M2,口径 P-13 未交付)。
 *
 * 取舍说明(条目级跳转 vs 整卡跳转):
 * spec「榜单卡可点击跳转」对三张榜单卡的总要求是「可点击并到达对应目标页」;TRACE-02 的
 * 目标页是**单个供应商**主页,而本卡并列多个供应商——整卡跳单一 `/suppliers/:id` 会把
 * 不同主体混指到同一详情,语义错误。故按「每条目独立可点击」实现(点击哪个主体就到哪个
 * 主体主页),并在卡头补「查看全部」出口;若线框要求整卡单跳,以本取舍为准并已在汇报中说明。
 */
const supplierHomePath = (supplierId: string): string => `/suppliers/${supplierId}`

/**
 * 首屏骨架行数:与注入层缺省返回条数(mock 5 条)对齐,加载态与成功态同构
 * (spec「骨架屏与最终内容结构同构」)。DataStateBoundary 的 RegionShape 不透传卡片形态,
 * 沿用样板口径:rows=条目数、columns=3 约对应每条目的信息段(名称·品类 / 信用分徽标 /
 * 好评率与标识)、header=true 对应卡头行。
 */
const TRUSTED_SUPPLIERS_SKELETON_ROWS = 5
const TRUSTED_SUPPLIERS_SKELETON_COLUMNS = 3

/** 信用分分档:唯一实现在 ./creditTone.ts(三张榜单卡共用,禁止各写一份) */

/** 卡头标题:字号与文字色取令牌;卡片外壳与首行装配一律由 EntityCard 承担(tasks 3.5) */
const TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.lg,
  color: designTokens.color.text,
}

/** 卡头说明:入选依据与非竞价口径(P-01,spec「非竞价脱敏展示」) */
const NOTE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.xs,
  color: designTokens.color.textTertiary,
}

/**
 * 卡头说明在副信息槽内的形态:本轮说明与条目列表同处一个槽位(tasks 3.5),
 * 底部分割线还原「卡头 / 列表」的分界;空态引导仍用 NOTE_STYLE,那里不需要分割线。
 */
const HEAD_NOTE_STYLE: CSSProperties = {
  ...NOTE_STYLE,
  paddingBottom: designTokens.space['2'],
  borderBottom: `1px solid ${designTokens.color.divider}`,
}

const MORE_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.primary,
  whiteSpace: 'nowrap',
}

const LIST_STYLE: CSSProperties = { listStyle: 'none', margin: 0, padding: 0 }

const ENTRY_STYLE: CSSProperties = { borderBottom: `1px solid ${designTokens.color.divider}` }

/** 条目链接:整条可点,跳该供应商主页;继承文字色、去下划线 */
const ENTRY_LINK_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  paddingBlock: designTokens.space['3'],
  color: designTokens.color.text,
  textDecoration: 'none',
}

const ENTRY_MAIN_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: designTokens.space['2'],
}

const NAME_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.text,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
}

const ENTRY_META_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['2'],
}

const META_TEXT_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textSecondary,
  fontVariantNumeric: 'tabular-nums',
}

/** 信用分徽标:浅底 + 深字(与 StatusBadge 同款),颜色取分档语义令牌 */
const creditChipStyle = (band: CreditBand): CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  flexShrink: 0,
  paddingInline: designTokens.space['1'],
  borderRadius: designTokens.radius.sm,
  background: band.bg,
  color: band.fg,
  fontSize: designTokens.fontSize.sm,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
})

/** 「放心供应商」标识:成功语义浅底 + 深字(02-设计令牌:语义色浅底做标签底) */
const TRUSTED_FLAG_STYLE: CSSProperties = {
  paddingInline: designTokens.space['1'],
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.successBg,
  color: designTokens.color.success,
  fontSize: designTokens.fontSize.xs,
  whiteSpace: 'nowrap',
}

/** 单条放心供应商:名称(契约侧脱敏)·品类 / 信用分语义色徽标 / 好评率 + 放心标识 */
function TrustedSupplierEntry({ supplier }: { supplier: TrustedSupplierItem }) {
  // 令牌经公共层取(页面禁直连 antd),分档阈值与色值均由 creditTone.ts 的公共来源派生
  const token = useThemeToken()
  const band = creditBand(supplier.creditScore, token)
  return (
    <li data-testid="home-trusted-supplier-item" style={ENTRY_STYLE}>
      <Link
        to={supplierHomePath(supplier.supplierId)}
        data-testid="home-trusted-supplier-link"
        aria-label={`查看 ${supplier.name} 的供应商主页`}
        style={ENTRY_LINK_STYLE}
      >
        <span style={ENTRY_MAIN_STYLE}>
          <span style={NAME_STYLE}>
            {supplier.name} · {supplier.category}
          </span>
          <span
            data-testid="home-trusted-supplier-credit"
            data-tone={band.tone}
            style={creditChipStyle(band)}
          >
            信用分 {supplier.creditScore} · {band.label}
          </span>
        </span>
        <span style={ENTRY_META_STYLE}>
          {/* reviewRate 为契约可选字段:缺省时不渲染该段,不臆造数值 */}
          {supplier.reviewRate === undefined ? null : (
            <span style={META_TEXT_STYLE}>好评率 {Math.round(supplier.reviewRate * 100)}%</span>
          )}
          {/* trusted 为契约可选字段:仅 true 时展示标识(动态授予/撤销,前台不推断) */}
          {supplier.trusted === true ? (
            <span data-testid="trusted-flag" style={TRUSTED_FLAG_STYLE}>
              放心供应商
            </span>
          ) : null}
        </span>
      </Link>
    </li>
  )
}

/**
 * 成功态卡片:卡头「放心供应商」+ 说明 + 条目列表(tasks 3.5 起外壳由 `EntityCard` 装配)。
 *
 * 槽位映射:标题槽 = 「放心供应商」;操作区槽 = 卡头「查看全部」入口(跳供应商列表页);
 * 副信息槽 = 入选依据说明 + 条目列表 —— 五槽位无法表达「一张卡含 N 条主体」,
 * 故条目列表按 tasks 3.5 口径整体留在副信息槽内,行结构不变(既有 `data-*` 断言零修改)。
 * 条目各自为独立链接(见 supplierHomePath 上方取舍说明)。
 */
function TrustedSupplierList({ suppliers }: { suppliers: TrustedSupplierItem[] }) {
  return (
    <EntityCard
      testId="home-trusted-suppliers-card"
      title={<h3 style={TITLE_STYLE}>放心供应商</h3>}
      actions={
        <Link to={SUPPLIER_LIST_PATH} style={MORE_STYLE} data-testid="home-trusted-suppliers-all">
          查看全部 ›
        </Link>
      }
      meta={
        <>
          <p style={HEAD_NOTE_STYLE}>信用分 ≥85 且无质量投诉 · 动态授予，非竞价</p>
          <ul style={LIST_STYLE}>
            {suppliers.map((supplier) => (
              <TrustedSupplierEntry key={supplier.supplierId} supplier={supplier} />
            ))}
          </ul>
        </>
      }
    />
  )
}

/**
 * 放心供应商卡:四态容器 + 成功态卡片。
 * 空态引导(四态设计说明 §5:标题给结论、动作给「动词 + 对象」):容器的缺省空态说明固定为
 * 「该区域暂无数据」,本卡的具体文案随引导动作槽注入(「暂无放心供应商」+「去逛找好店」→ /shops)。
 * 错误态由容器给出失败原因与「重试」(onRetry),此处接 useApiQuery 的 retry。
 */
export function TrustedSuppliersCard({ load = fetchTrustedSuppliers }: TrustedSuppliersCardProps) {
  const { state, retry } = useApiQuery({
    // 查询键唯一来源 `query/keys.ts`;trustedOnly 作为参数并进键(不各自拼键,design.md D8)
    queryKey: withQueryParams(queryKeys.trace.listSuppliers, { trustedOnly: true }),
    query: load,
    isEmpty: (suppliers) => suppliers.length === 0,
  })

  return (
    <DataStateBoundary
      label="放心供应商"
      testId="home-trusted-suppliers"
      state={state}
      shape={{
        rows: TRUSTED_SUPPLIERS_SKELETON_ROWS,
        columns: TRUSTED_SUPPLIERS_SKELETON_COLUMNS,
        header: true,
      }}
      onRetry={retry}
      emptyAction={
        <>
          <p style={NOTE_STYLE}>暂无放心供应商</p>
          <Link to="/shops" data-testid="home-trusted-suppliers-empty-link">
            去逛找好店
          </Link>
        </>
      }
    >
      {(suppliers) => <TrustedSupplierList suppliers={suppliers} />}
    </DataStateBoundary>
  )
}