/**
 * 价目表编辑区(M-03;openspec 变更 add-manage-backoffice-pages · 任务 2.1 / 2.2、
 * spec「档案与价目表维护」、design.md D1 / D6)。
 *
 * 三条硬口径:
 * 1. **保存前就要说明生效范围**(任务 2.2):「价目表改动将反映到一店一档公示页」是常驻提示,
 *    不是保存后才出现的 toast;保存成功后再给可核对的版本号与更新时间(CRED-7 返回值)。
 * 2. **未改动不提交**:整表快照判脏(`isPriceListDirty`),未改动时点保存只提示、不调写函数;
 *    不靠按钮 disabled 掩盖——按钮始终可点,行为由判脏决定。
 * 3. **保存经意图层**:键由 `useIntentKey` 给出(场景 `cred.price`),以第三参数交给
 *    `savePriceList`;A-04 的乐观锁 `version` 取最近一次查询/保存结果,不在前端自增。
 *
 * 契约边界:
 * - 价目表查询(CRED-6)是「当前表 + 历史版本」的单对象,不是分页列表,故本区不使用
 *   `useApiPagedQuery`;读仍只经 `features/manage/profile/data.ts` 的端点函数(D2)。
 * - 条目没有稳定 id:编辑行键只服务 React 列表;提交时按行序提交完整 `items`。
 */
import { useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { designTokens } from '@minsheng/ui'
import { formatDateTime } from '@minsheng/shared'
import { useIntentKey } from '../../../hooks/useIntentKey'
import { savePriceList } from './data'
import type { PriceListDetail, PriceListUpdateResult } from './data'
import {
  CRED_PRICE_INTENT,
  NO_CHANGE_MESSAGE,
  SAVE_FAILED_FALLBACK,
  SAVE_UNKNOWN_FALLBACK,
  buildPriceIntentPayload,
  buildPriceListUpdate,
  describeSaveFailure,
  isPriceListDirty,
  normalizePriceRow,
  toPriceRows,
  validatePriceRows,
} from './model'
import type { PriceRow, SaveFeedback } from './model'

/** 表单与字段的可访问名称 / 定位标识 */
const FORM_LABEL = '价目表维护表单'
const SECTION_TITLE = '价目表维护'

/** 生效范围提示(任务 2.2 的验收文案,必须出现在保存之前) */
const SCOPE_NOTICE = '价目表改动将反映到一店一档公示页，保存前请核对条目与价格。'

/** 表格列顺序即渲染顺序;金额列右对齐 + 等宽数字,与 S-02 价目表观感一致 */
const COLUMNS = ['名称', '规格', '单位', '价格（元）', '操作'] as const

const ROOT_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

const TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.lg,
  fontWeight: 600,
  color: designTokens.color.text,
}

/** 生效范围提示:浅底提示条,保存前常驻 */
const NOTICE_STYLE: CSSProperties = {
  margin: 0,
  padding: designTokens.space['3'],
  borderRadius: designTokens.radius.md,
  border: `1px solid ${designTokens.color.border}`,
  background: designTokens.color.bgPage,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
}

const META_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textTertiary,
  fontVariantNumeric: 'tabular-nums',
}

const TABLE_STYLE: CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: designTokens.fontSize.md,
}

const HEADER_CELL_STYLE: CSSProperties = {
  padding: designTokens.space['2'],
  borderBottom: `1px solid ${designTokens.color.border}`,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
  fontWeight: 500,
  textAlign: 'left',
}

const CELL_STYLE: CSSProperties = {
  padding: designTokens.space['2'],
  borderBottom: `1px solid ${designTokens.color.border}`,
  verticalAlign: 'middle',
}

const INPUT_STYLE: CSSProperties = {
  boxSizing: 'border-box',
  width: '100%',
  padding: `${designTokens.space['1']} ${designTokens.space['2']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
  fontFamily: designTokens.fontFamily.sans,
}

/** 金额输入:右对齐 + 等宽数字,与只读价目表的金额列观感一致 */
const PRICE_INPUT_STYLE: CSSProperties = {
  ...INPUT_STYLE,
  textAlign: 'right',
  fontVariantNumeric: 'tabular-nums',
}

const NOTE_STYLE: CSSProperties = {
  margin: 0,
  paddingBlock: designTokens.space['3'],
  color: designTokens.color.textTertiary,
  fontSize: designTokens.fontSize.md,
}

const actionsStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['3'],
}

const PRIMARY_BUTTON_STYLE: CSSProperties = {
  padding: `${designTokens.space['2']} ${designTokens.space['5']}`,
  border: 'none',
  borderRadius: designTokens.radius.md,
  background: designTokens.color.primary,
  color: designTokens.color.textOnPrimary,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
}

const SECONDARY_BUTTON_STYLE: CSSProperties = {
  padding: `${designTokens.space['2']} ${designTokens.space['4']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
}

const DANGER_BUTTON_STYLE: CSSProperties = {
  ...SECONDARY_BUTTON_STYLE,
  color: designTokens.color.error,
}

function feedbackStyle(tone: SaveFeedback['tone']): CSSProperties {
  return {
    margin: 0,
    fontSize: designTokens.fontSize.md,
    color: tone === 'error' ? designTokens.color.error : designTokens.color.textSecondary,
  }
}

export interface PriceListEditorProps {
  /** 当前商户编号(CRED-6/7 路径参数) */
  readonly merchantId: string
  /** CRED-6 查询结果(含当前版本与历史) */
  readonly initial: PriceListDetail
  /** 意图记录的路由标识 */
  readonly route: string
}

/**
 * 价目表编辑区:受控行编辑 + 整表判脏 + 意图键提交。
 *
 * 版本号是乐观锁的唯一依据:初始取 `initial.version`,保存成功后取服务端返回的新版本;
 * 前端 MUST NOT 自增版本号,否则并发编辑会被静默覆盖(契约 3007)。
 */
export function PriceListEditor({ merchantId, initial, route }: PriceListEditorProps) {
  const initialRows = toPriceRows(initial)
  const [rows, setRows] = useState<readonly PriceRow[]>(initialRows)
  const [baseline, setBaseline] = useState<readonly PriceRow[]>(initialRows)
  const [version, setVersion] = useState(initial.version)
  const [feedback, setFeedback] = useState<SaveFeedback | null>(null)

  // 新增行的稳定键计数器:初值取初始行数,删除不回收,避免 key 冲突
  const rowCounterRef = useRef(initialRows.length)
  const submittedResultRef = useRef<PriceListUpdateResult | null>(null)
  const failureRef = useRef<string | null>(null)
  // 用带显式返回类型的读取函数,避免 TS 把 ref 的 current 按「本函数内只赋过 null」窄化成 never
  const readSubmittedResult = (): PriceListUpdateResult | null => submittedResultRef.current

  const intent = useIntentKey({
    intent: CRED_PRICE_INTENT,
    payload: buildPriceIntentPayload(rows, version),
    route,
  })

  const submitting = intent.phase === 'submitting'
  const locked = intent.phase === 'unknown'

  const updateRow = (id: string, patch: Partial<PriceRow>) => {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  const addRow = () => {
    const id = `price-row-new-${rowCounterRef.current}`
    rowCounterRef.current += 1
    setRows((current) => [...current, { id, name: '', spec: '', unit: '', price: '' }])
  }

  const removeRow = (id: string) => {
    setRows((current) => current.filter((row) => row.id !== id))
  }

  const handleSubmit = async () => {
    if (!isPriceListDirty(rows, baseline)) {
      // 未改动不提交:不碰 submit、不碰写函数,只给可感知反馈
      setFeedback({ tone: 'info', text: NO_CHANGE_MESSAGE })
      return
    }

    const validation = validatePriceRows(rows)
    if (validation !== null) {
      setFeedback({ tone: 'error', text: validation })
      return
    }

    // 提交快照:若提交期间继续编辑,基线只回写本次已提交的内容,新编辑仍是未保存
    const submittedRows = rows.map(normalizePriceRow)
    const body = buildPriceListUpdate(submittedRows, version)

    setFeedback(null)
    submittedResultRef.current = null
    failureRef.current = null

    const outcome = await intent.submit(async ({ key }) => {
      try {
        const result = await savePriceList(merchantId, body, key)
        submittedResultRef.current = result
        // 显式回 200/0:业务数据另存于 ref,用于成功提示里的版本与时间核对
        return { status: 200, code: 0 }
      } catch (cause) {
        failureRef.current = describeSaveFailure(cause)
        throw cause
      }
    })

    if (outcome === 'success') {
      const result = readSubmittedResult()
      setBaseline(submittedRows)
      if (typeof result?.version === 'number') setVersion(result.version)
      const updatedAt = result?.updatedAt
      setFeedback({
        tone: 'success',
        text:
          updatedAt === undefined
            ? '价目表已保存，改动已反映到一店一档公示页。'
            : `价目表已保存：版本 ${result?.version ?? version}，更新时间 ${formatDateTime(updatedAt)}。改动已反映到一店一档公示页。`,
      })
      return
    }

    if (outcome === 'failed' || outcome === 'unknown') {
      setFeedback({
        tone: 'error',
        text:
          failureRef.current ??
          (outcome === 'unknown' ? SAVE_UNKNOWN_FALLBACK : SAVE_FAILED_FALLBACK),
      })
    }
  }

  return (
    <div data-testid="manage-profile-price-editor" style={ROOT_STYLE}>
      <h2 style={TITLE_STYLE}>{SECTION_TITLE}</h2>

      {/* 任务 2.2:保存前常驻的生效范围说明,不依赖保存动作 */}
      <p data-testid="price-list-scope-notice" style={NOTICE_STYLE}>
        {SCOPE_NOTICE}
      </p>
      <p data-testid="price-list-current-version" style={META_STYLE}>
        当前版本：{version}
      </p>

      <form
        aria-label={FORM_LABEL}
        onSubmit={(event) => {
          event.preventDefault()
          void handleSubmit()
        }}
      >
        <table aria-label="价目表编辑" style={TABLE_STYLE}>
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" style={HEADER_CELL_STYLE}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const line = index + 1
              return (
                <tr key={row.id} data-testid="price-row">
                  <td style={CELL_STYLE}>
                    <input
                      aria-label={`第 ${line} 行名称`}
                      type="text"
                      value={row.name}
                      placeholder="条目名称"
                      onChange={(event) => updateRow(row.id, { name: event.target.value })}
                      style={INPUT_STYLE}
                    />
                  </td>
                  <td style={CELL_STYLE}>
                    <input
                      aria-label={`第 ${line} 行规格`}
                      type="text"
                      value={row.spec}
                      placeholder="规格（可选）"
                      onChange={(event) => updateRow(row.id, { spec: event.target.value })}
                      style={INPUT_STYLE}
                    />
                  </td>
                  <td style={CELL_STYLE}>
                    <input
                      aria-label={`第 ${line} 行单位`}
                      type="text"
                      value={row.unit}
                      placeholder="单位（可选）"
                      onChange={(event) => updateRow(row.id, { unit: event.target.value })}
                      style={INPUT_STYLE}
                    />
                  </td>
                  <td style={CELL_STYLE}>
                    <input
                      aria-label={`第 ${line} 行价格`}
                      type="text"
                      inputMode="decimal"
                      value={row.price}
                      placeholder="0.00"
                      onChange={(event) => updateRow(row.id, { price: event.target.value })}
                      style={PRICE_INPUT_STYLE}
                    />
                  </td>
                  <td style={CELL_STYLE}>
                    <button
                      type="button"
                      aria-label={`删除第 ${line} 行`}
                      onClick={() => removeRow(row.id)}
                      style={DANGER_BUTTON_STYLE}
                    >
                      删除
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {rows.length === 0 ? (
          <p data-testid="price-list-rows-empty" style={NOTE_STYLE}>
            暂无价目条目，点击「新增条目」开始维护。
          </p>
        ) : null}

        <div style={{ ...actionsStyle, marginTop: designTokens.space['3'] }}>
          <button type="button" onClick={addRow} style={SECONDARY_BUTTON_STYLE}>
            新增条目
          </button>
          <button type="submit" disabled={submitting || locked} style={PRIMARY_BUTTON_STYLE}>
            {submitting ? '保存中…' : '保存价目表'}
          </button>
          {locked ? (
            <button
              type="button"
              onClick={intent.acknowledgeMissing}
              style={SECONDARY_BUTTON_STYLE}
            >
              确认记录中没有，继续提交
            </button>
          ) : null}
        </div>
      </form>

      {feedback === null ? null : (
        <p
          data-testid="manage-profile-price-feedback"
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          style={feedbackStyle(feedback.tone)}
        >
          {feedback.text}
        </p>
      )}
    </div>
  )
}

export default PriceListEditor