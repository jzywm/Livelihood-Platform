import { theme } from 'antd'
import type { ComponentType, CSSProperties, ReactNode } from 'react'
import { StatusErrorIcon, StatusNeutralIcon, StatusSuccessIcon } from '../icons'
import { designTokens } from '../tokens/tokens'

/**
 * 公示对照表(spec「公示对照表呈现标准、实际与差异」,tasks 2.2)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——自绘,不透传底层属性;
 * - 收窄:入参只有数据与文案——`rows` / `label`(必填,同时作为区域可访问名称)/
 *   `emptyText`(缺省「暂无公示项」)/ `footnote`(缺省「公示内容以页面为准」)/
 *   `testId`(缺省 'disclosure-table');`diff` 缺省归入「待核实」,不猜成「一致」。
 * - 断言:三档差异以文字呈现且 data-diff 与图标 aria-hidden 正确 / 脱敏值与标准值同排
 *   呈现且对照关系不丢失 / note 提供时以 data-note 呈现在对应行 / rows 为空时呈现空态
 *   且不渲染 table / 无路由与角色上下文时直接渲染不抛错(均落在 ./DisclosureTable.test.tsx)。
 *
 * 三条硬约束:
 * 1. MUST NOT 判断数据分级授权与角色:本组件只接收调用方已授权的结果,无权数据由统一数据
 *    访问层与四态容器拦截(spec「公示对照表呈现标准、实际与差异」)。
 * 2. MUST NOT 自行脱敏:脱敏值由调用方传入,组件只保证脱敏后的实际值与标准值仍并排可对照
 *    (spec Scenario「脱敏值仍可对照」)。
 * 3. 差异不只靠颜色:差异列同时给出文字与图标,图标 aria-hidden 且与文字并存
 *    (apps/docs/03-组件与交互规范.md §3「状态不单靠颜色」、§6)。
 */

/** 差异三档:一致 / 不一致 / 待核实(后者含调用方未给出判断的情形) */
export type DisclosureDiff = 'match' | 'mismatch' | 'unknown'

/** 单条公示项:业务侧把各域字段映射成本结构,组件不做字段取值与脱敏 */
export interface DisclosureRow {
  /** 稳定键,用于列表渲染与断言 */
  key: string
  /** 公示项名称(如「退换货时限」) */
  item: string
  /** 标准值;需要脱敏的字段由调用方传入脱敏后的值 */
  standard: ReactNode
  /** 实际值;需要脱敏的字段由调用方传入脱敏后的值 */
  actual: ReactNode
  /** 差异档位;缺省按 unknown(待核实)呈现,不默认判为一致 */
  diff?: DisclosureDiff
  /** 行级备注(如「以门店现场公示为准」),以 data-note 呈现 */
  note?: string
}

export interface DisclosureTableProps {
  /** 公示项集合;空数组呈现空态且不渲染 table */
  rows: readonly DisclosureRow[]
  /** 区域可访问名称,也是断言定位点(必填) */
  label: string
  /** 空态文案,缺省「暂无公示项」 */
  emptyText?: string
  /** 表下标注位,缺省「公示内容以页面为准」 */
  footnote?: string
  /** 根节点测试标识,缺省 'disclosure-table' */
  testId?: string
}

/** 档位 → 文字:差异语义的第一通道,与图标并存 */
const DIFF_TEXT: Record<DisclosureDiff, string> = {
  match: '一致',
  mismatch: '不一致',
  unknown: '待核实',
}

/**
 * 档位 → 图标:与文字并存的第二通道,图形取统一图标层具名图标(../icons,唯一来源),
 * 不在本文件内联图形(spec「图标只有一处来源」)。
 */
const DIFF_ICONS: Record<DisclosureDiff, ComponentType<{ style?: CSSProperties }>> = {
  /** 一致:勾 */
  match: StatusSuccessIcon,
  /** 不一致:叉(违规语义,同 03 §3 error 档) */
  mismatch: StatusErrorIcon,
  /** 待核实:空心圆,不指向成败 */
  unknown: StatusNeutralIcon,
}

/** 图标容器样式:随字号缩放(width/height 取 1em),不参与文字排版 */
const ICON_STYLE: CSSProperties = { display: 'block', flexShrink: 0 }

/** 缺省档位归一:未给出判断时按「待核实」处理,不猜成「一致」 */
function normalizeDiff(diff: DisclosureDiff | undefined): DisclosureDiff {
  return diff ?? 'unknown'
}

/**
 * 公示对照表:四列(公示项 / 标准 / 实际 / 差异)真实 table 语义。
 * 根节点 aria-label 给出区域可读名称,每行暴露 data-diff,备注与表下标注分别以
 * data-note / data-footnote 呈现,便于断言且不依赖样式类名。
 */
export function DisclosureTable({
  rows,
  label,
  emptyText = '暂无公示项',
  footnote = '公示内容以页面为准',
  testId = 'disclosure-table',
}: DisclosureTableProps) {
  const { token } = theme.useToken()
  const space = designTokens.space
  const isEmpty = rows.length === 0

  /** 档位 → 令牌对(浅底 + 深字):不一致按「违规」取 error,待核实借中性层级令牌 */
  const toneOf: Record<DisclosureDiff, { readonly fg: string; readonly bg: string }> = {
    match: { fg: token.colorSuccess, bg: token.colorSuccessBg },
    mismatch: { fg: token.colorError, bg: token.colorErrorBg },
    unknown: { fg: token.colorTextTertiary, bg: token.colorSplit },
  }

  const tableStyle: CSSProperties = {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: token.fontSize,
    color: token.colorText,
  }
  const headCellStyle: CSSProperties = {
    padding: `${space['2']} ${space['3']}`,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: token.colorBorder,
    background: token.colorFillAlter,
    color: token.colorTextSecondary,
    fontSize: token.fontSizeSM,
    fontWeight: 600,
    textAlign: 'left',
    whiteSpace: 'nowrap',
  }
  const itemCellStyle: CSSProperties = {
    padding: `${space['2']} ${space['3']}`,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: token.colorSplit,
    fontWeight: 400,
    textAlign: 'left',
    verticalAlign: 'top',
  }
  const cellStyle: CSSProperties = {
    padding: `${space['2']} ${space['3']}`,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: token.colorSplit,
    textAlign: 'left',
    verticalAlign: 'top',
  }
  const noteStyle: CSSProperties = {
    marginTop: space['1'],
    color: token.colorTextTertiary,
    fontSize: token.fontSizeSM,
  }
  const emptyStyle: CSSProperties = { margin: 0, color: token.colorTextSecondary, fontSize: token.fontSizeSM }
  const footnoteStyle: CSSProperties = {
    margin: `${space['2']} 0 0`,
    color: token.colorTextTertiary,
    fontSize: token.fontSizeSM,
  }

  return (
    <section aria-label={label} data-testid={testId}>
      {isEmpty ? (
        <p data-testid={`${testId}-empty`} style={emptyStyle}>
          {emptyText}
        </p>
      ) : (
        <table style={tableStyle}>
          <thead>
            <tr>
              <th scope="col" style={headCellStyle}>
                公示项
              </th>
              <th scope="col" style={headCellStyle}>
                标准
              </th>
              <th scope="col" style={headCellStyle}>
                实际
              </th>
              <th scope="col" style={headCellStyle}>
                差异
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const diff = normalizeDiff(row.diff)
              const { fg, bg } = toneOf[diff]
              const DiffIcon = DIFF_ICONS[diff]
              const markStyle: CSSProperties = {
                display: 'inline-flex',
                alignItems: 'center',
                gap: space['1'],
                padding: `0 ${space['1']}`,
                borderRadius: token.borderRadiusSM,
                background: bg,
                color: fg,
                fontSize: token.fontSizeSM,
                lineHeight: token.lineHeight,
                whiteSpace: 'nowrap',
              }

              return (
                <tr key={row.key} data-diff={diff} data-row-key={row.key}>
                  <th scope="row" style={itemCellStyle}>
                    {row.item}
                    {row.note ? (
                      <div data-note={row.note} style={noteStyle}>
                        {row.note}
                      </div>
                    ) : null}
                  </th>
                  <td style={cellStyle}>{row.standard}</td>
                  <td style={cellStyle}>{row.actual}</td>
                  <td style={cellStyle}>
                    <span style={markStyle}>
                      <DiffIcon style={ICON_STYLE} />
                      {DIFF_TEXT[diff]}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <p data-footnote={footnote} style={footnoteStyle}>
        {footnote}
      </p>
    </section>
  )
}