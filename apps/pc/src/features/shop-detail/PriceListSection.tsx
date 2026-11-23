import type { CSSProperties } from 'react'
import { designTokens } from '@minsheng/ui'
import { DATE_PLACEHOLDER, formatDateTime, formatMoney } from '@minsheng/shared'
import type { cred } from '@minsheng/api-client/src/generated'

/**
 * 一店一档 · 价目表只读区(tasks 2.3,spec Requirement「价目表与禁入承诺按契约展示」,
 * design.md D3 / D7,数据源 CRED-04 的 `priceList`)。
 *
 * 口径:
 * - 只映射契约既有字段:`items` 的 `name` / `spec` / `unit` / `price`,以及 `version` /
 *   `updatedAt`;契约没有的字段一律不补(design.md D3);
 * - `price` 是 number:一律经 `@minsheng/shared` 的 `formatMoney` 呈现,组件内不拼千分位、
 *   不截断、不四舍五入、不做字符串截断(裁决 R3;金额唯一格式化来源);
 * - 金额列右对齐 + 等宽数字(`textAlign: right` + `fontVariantNumeric: tabular-nums`),
 *   表头与单元格同时右对齐,保证同一列的小数点纵向对齐(裁决 R3);
 *   **未**复用 `packages/ui` 的 `createAmountColumn`:它现在的产出是 `DataColumn<T>`
 *   (窄列 DSL,只按列语义声明对齐 / 数值 / 可排序等,再由表格映射成底层列),并非 antd 列类型;
 *   本区不复用它,是因为这里要的是「价格清单」的专用呈现(静态只读价目表,含规格 / 单位等
 *   契约字段),而不是后台表格列。本区的金额格式化仍只走同一条 `formatMoney`,
 *   不写第二套金额拼装(偏差记入 DEVIATION);
 * - 只读:不出现定价 / 修改 / 编辑 / 保存入口,不放禁用按钮冒充可用功能
 *   (design.md D7,spec Scenario「不造假入口」);
 * - 空态:`items` 缺省或空数组都在原位显示「暂无公示」,不留空表头、不显示骨架
 *   (spec「单分区为空不塌陷」同类口径);
 * - 版本 / 更新时间:缺失(或空白、非法时间)时**不渲染该片段**,不写「未知」「—」等占位,
 *   不编造版本号与时间(裁决 R4);
 * - 本组件不取数、不读路由、不判断角色:数据态由页面四态容器表达(与 `ShopHeader` 一致)。
 */

type PriceListResult = cred.components['schemas']['PriceListResult']
type PriceListItem = cred.components['schemas']['PriceListItem']

/** 空态文案:契约 `items` 缺省或为空数组时原位显示(裁决 R4) */
const EMPTY_TEXT = '暂无公示'

/** 版本 / 更新时间标签:片段只在有值时渲染,标签本身不单独出现(裁决 R4) */
const VERSION_LABEL = '版本'
const UPDATED_AT_LABEL = '更新时间'

/** 列定义:顺序即渲染顺序;金额列是唯一的右对齐列(裁决 R4 / R3) */
const COLUMNS = [
  { key: 'name', title: '名称' },
  { key: 'spec', title: '规格' },
  { key: 'unit', title: '单位' },
  { key: 'price', title: '价格(元)' },
] as const

type ColumnKey = (typeof COLUMNS)[number]['key']

/** 金额列键:右对齐与等宽数字只作用于它(字面量类型,供 `cellText` 收窄列键) */
const PRICE_COLUMN_KEY = 'price'

/** 区块根:纵向排列「表头信息 + 表格 / 空态」 */
const ROOT_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['3'],
}

/** 表头信息行:标题与版本 / 更新时间同排,窄屏换行 */
const HEADER_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  gap: designTokens.space['3'],
}

const TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.lg,
  fontWeight: 600,
  color: designTokens.color.text,
}

/** 版本 / 更新时间:次要信息,等宽数字便于版本号与时间对齐 */
const META_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textTertiary,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
}

/** 只读表格:铺满区块宽度,行间用边框分隔(design.md D3「只读表格」) */
const TABLE_STYLE: CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: designTokens.fontSize.md,
}

/** 表头单元格:与数据行共用内边距,底部一条分隔线 */
const headerCellStyle = (alignRight: boolean): CSSProperties => ({
  padding: designTokens.space['2'],
  borderBottom: `1px solid ${designTokens.color.border}`,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
  fontWeight: 500,
  textAlign: alignRight ? 'right' : 'left',
})

/** 数据单元格:金额列右对齐 + 等宽数字(裁决 R3) */
const cellStyle = (alignRight: boolean): CSSProperties => ({
  padding: designTokens.space['2'],
  borderBottom: `1px solid ${designTokens.color.border}`,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
  textAlign: alignRight ? 'right' : 'left',
  fontVariantNumeric: alignRight ? 'tabular-nums' : undefined,
})

/** 空态:原位显示,不塌陷、不显示表头(裁决 R4) */
const EMPTY_STYLE: CSSProperties = {
  margin: 0,
  paddingBlock: designTokens.space['4'],
  color: designTokens.color.textTertiary,
  fontSize: designTokens.fontSize.md,
}

/**
 * 单元格取值:金额唯一走 `formatMoney`;可选字段(spec / unit)缺失时留空,
 * 不写「—」等占位冒充一个真实值(裁决 R4 同口径)。
 */
function cellText(item: PriceListItem, key: ColumnKey): string {
  if (key === PRICE_COLUMN_KEY) {
    // price 是契约必填 number:只格式化,不截断、不取整
    return formatMoney(item.price)
  }
  return item[key] ?? ''
}

/** 版本片段:只有拿到有限的数字版本号才渲染,不做 `v` 前缀等自造格式 */
function versionText(version: PriceListResult['version'] | undefined): string | undefined {
  if (typeof version !== 'number' || !Number.isFinite(version)) {
    return undefined
  }
  return `${VERSION_LABEL}：${version}`
}

/**
 * 更新时间片段:`updatedAt` 缺失 / 空白 / 无法解析为时间时返回 undefined,
 * 由调用处整段不渲染——不补「未知」也不显示 shared 的日期占位符(裁决 R4)。
 */
function updatedAtText(updatedAt: PriceListResult['updatedAt'] | undefined): string | undefined {
  const raw = updatedAt?.trim() ?? ''
  if (raw === '') {
    return undefined
  }
  const formatted = formatDateTime(raw)
  if (formatted === DATE_PLACEHOLDER) {
    return undefined
  }
  return `${UPDATED_AT_LABEL}：${formatted}`
}

export interface PriceListSectionProps {
  /** CRED-04 返回的已公示价目表(`MerchantDetail.priceList`) */
  priceList?: PriceListResult
}

/**
 * 价目表只读区。
 *
 * `items` 缺省或为空数组 → 原位「暂无公示」;`version` / `updatedAt` 缺失 → 对应片段不渲染;
 * 金额列右对齐且等宽数字,格式统一由 `formatMoney` 决定。
 */
export function PriceListSection({ priceList }: PriceListSectionProps) {
  const items = priceList?.items ?? []
  const version = versionText(priceList?.version)
  const updatedAt = updatedAtText(priceList?.updatedAt)

  return (
    <section data-testid="shop-detail-price-list" aria-label="价目表" style={ROOT_STYLE}>
      <header style={HEADER_STYLE}>
        <h2 data-testid="price-list-title" style={TITLE_STYLE}>
          价目表
        </h2>
        {version === undefined ? null : (
          <span data-testid="price-list-version" style={META_STYLE}>
            {version}
          </span>
        )}
        {updatedAt === undefined ? null : (
          <span data-testid="price-list-updated-at" style={META_STYLE}>
            {updatedAt}
          </span>
        )}
      </header>
      {items.length === 0 ? (
        // 空态原位:不渲染空表格,避免留下只有表头的假数据区
        <p data-testid="price-list-empty" style={EMPTY_STYLE}>
          {EMPTY_TEXT}
        </p>
      ) : (
        <table data-testid="price-list-table" style={TABLE_STYLE}>
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  data-column={column.key}
                  style={headerCellStyle(column.key === PRICE_COLUMN_KEY)}
                >
                  {column.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => (
              // 契约条目没有稳定 id,key 用「下标 + 名称」保证同名校验与重复项都不丢
              <tr key={`${index}-${item.name}`} data-testid="price-list-row">
                {COLUMNS.map((column) => (
                  <td
                    key={column.key}
                    data-field={column.key}
                    style={cellStyle(column.key === PRICE_COLUMN_KEY)}
                  >
                    {cellText(item, column.key)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}