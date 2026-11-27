/**
 * 秒杀活动新建 / 编辑表单(openspec 变更 add-manage-backoffice-pages · 任务 6.1 / 6.2;
 * spec Requirement「秒杀活动配置」两个 Scenario,design.md D4 / D6 / D7)。
 *
 * 三个约束:
 * 1. **字段只取契约 `SeckillActivity` 已有字段**:商品(`item`)、秒杀价、活动库存
 *    (`totalStock`)、每人限购(`purchaseLimit`)、开始 / 结束时间;不自造活动名、折扣率等字段。
 *    新建活动没有商品选择端点,商品选项来自「既有活动的商品」,契约没有的字段不臆造;
 * 2. **进行中活动不可改库存**(spec Scenario「进行中活动不可改库存」):`ONGOING` / `ENDED`
 *    的库存输入禁用,并在字段旁写明原因;预告(`UPCOMING`)可编辑;
 * 3. **提交前做时间区间冲突校验**(spec Scenario「时间重叠被拒绝」):用既有活动的
 *    `[startAt, endAt)` 与表单区间比对,重叠则阻止提交并点名冲突活动;编辑时排除自己。
 *    冲突校验先于页面侧写开关,保证本场景不依赖任何写端点即可验收。
 *
 * 意图键(D6):写表单的键由 `useIntentKey` 给出,经 `Form` 的 `intentKey` 原样交给提交回调;
 * 本组件不生成兜底键。PROD 骨架未实现期间页面不会真正提交写请求(见 `data.ts` 的开关)。
 */
import { useMemo, useState } from 'react'
import { Form, SectionTitle, designTokens } from '@minsheng/ui'
import { useIntentKey } from '../../../hooks/useIntentKey'
import { MANAGE_SECKILL_PATH } from '../../../routes/paths'
import { isSeckillStockEditable } from './data'
import type { SeckillActivity } from './data'
import { describeSeckillTimeConflict, findSeckillTimeConflict } from './conflict'
import { fromDateTimeInputValue, toDateTimeInputValue } from './datetimeInput'
import { seckillStockLockReason } from './display'

/** 场景 slug:进入幂等键前缀(D6);名称固定,便于排障时识别本业务 */
const INTENT_SLUG = 'manage.seckill'

/** 秒杀价形态:大于 0 的金额,最多两位小数(与契约「元,字符串小数」同口径) */
const PRICE_PATTERN = /^\d+(\.\d{1,2})?$/

/** 非负整数字符串(库存);限购用正整数 */
const NON_NEGATIVE_INTEGER_PATTERN = /^\d+$/

/** 表单提交给页面的草稿:字段名与契约 `SeckillActivity` 对齐 */
export interface SeckillDraft {
  /** 编辑时的活动编号;新建省略 */
  readonly actId?: string
  readonly itemId: string
  readonly itemName: string
  readonly seckillPrice: string
  readonly totalStock: number
  readonly purchaseLimit: number
  /** ISO 8601(UTC) */
  readonly startAt: string
  /** ISO 8601(UTC) */
  readonly endAt: string
}

/** 提交上下文:意图键由 `useIntentKey` 给出并原样透传(D6),页面不得自行换键 */
export interface SeckillSubmitContext {
  readonly intentKey: string
}

export interface SeckillActivityEditorProps {
  readonly mode: 'create' | 'edit'
  /** 编辑时的源活动;新建时省略 */
  readonly activity?: SeckillActivity
  /** 冲突基线:本商户既有活动 */
  readonly activities: readonly SeckillActivity[]
  readonly onCancel: () => void
  /** 校验全部通过后调用;写开关与真实提交由页面负责,意图键随上下文透传 */
  readonly onSubmit: (draft: SeckillDraft, context: SeckillSubmitContext) => void
}

/** 表单值:原生控件给的都是字符串,解析失败由提交前的校验兜底 */
type EditorValues = Record<string, string>

/** 新建活动的默认值:限购给契约示例的 1 件,其余留空由用户填写 */
const CREATE_INITIAL_VALUES: EditorValues = {
  itemId: '',
  seckillPrice: '',
  totalStock: '',
  purchaseLimit: '1',
  startAt: '',
  endAt: '',
}

const fieldStyle = {
  marginBottom: designTokens.space['4'],
} as const

const inputStyle = {
  width: '100%',
  boxSizing: 'border-box',
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
} as const

const disabledInputStyle = {
  ...inputStyle,
  background: designTokens.color.divider,
  color: designTokens.color.textDisabled,
  cursor: 'not-allowed',
} as const

const lockReasonStyle = {
  margin: `${designTokens.space['1']} 0 0`,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.warning,
} as const

const errorStyle = {
  margin: `${designTokens.space['2']} 0`,
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.error,
} as const

const hintStyle = {
  margin: `0 0 ${designTokens.space['3']}`,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.textSecondary,
} as const

const actionsStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: designTokens.space['3'],
} as const

const primaryButtonStyle = {
  padding: `${designTokens.space['2']} ${designTokens.space['5']}`,
  border: 'none',
  borderRadius: designTokens.radius.md,
  background: designTokens.color.primary,
  color: designTokens.color.textOnPrimary,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
} as const

const secondaryButtonStyle = {
  padding: `${designTokens.space['2']} ${designTokens.space['4']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
} as const

export function SeckillActivityEditor({
  mode,
  activity,
  activities,
  onCancel,
  onSubmit,
}: SeckillActivityEditorProps) {
  const isEdit = mode === 'edit' && activity !== undefined
  const title = isEdit ? '编辑秒杀活动' : '新建秒杀活动'

  // 新建活动的商品选项只能来自既有活动(契约没有商品选择端点,不自造字段)
  const itemOptions = useMemo(() => {
    const byId = new Map<string, string>()
    for (const candidate of activities) {
      if (!byId.has(candidate.item.itemId)) byId.set(candidate.item.itemId, candidate.item.name)
    }
    if (activity !== undefined && !byId.has(activity.item.itemId)) {
      byId.set(activity.item.itemId, activity.item.name)
    }
    return [...byId.entries()].map(([value, label]) => ({ value, label }))
  }, [activities, activity])

  const initialValues = useMemo<EditorValues>(() => {
    if (activity === undefined) return CREATE_INITIAL_VALUES
    return {
      itemId: activity.item.itemId,
      seckillPrice: activity.seckillPrice,
      totalStock: String(activity.totalStock),
      purchaseLimit: String(activity.purchaseLimit),
      startAt: toDateTimeInputValue(activity.startAt),
      endAt: toDateTimeInputValue(activity.endAt),
    }
  }, [activity])

  // 表单值镜像:只用于推导意图指纹(D6);真正的校验与提交仍以 Form 回传的值为准
  const [currentValues, setCurrentValues] = useState<EditorValues>(initialValues)
  const [error, setError] = useState<string | null>(null)

  const payload = useMemo(
    () => ({
      mode,
      actId: activity?.actId ?? null,
      values: currentValues,
    }),
    [mode, activity?.actId, currentValues],
  )
  const { key } = useIntentKey({
    intent: INTENT_SLUG,
    // 意图记录按页面路由归属(M-41);路径不写第二份字面量,取 routes/paths.ts 的既有常量
    route: MANAGE_SECKILL_PATH,
    payload,
  })

  const stockLocked = activity !== undefined && !isSeckillStockEditable(activity)
  const stockLockReason = activity === undefined ? null : seckillStockLockReason(activity.status)

  const handleFinish = (raw: EditorValues, context: SeckillSubmitContext) => {
    setError(null)

    const itemId = isEdit && activity !== undefined ? activity.item.itemId : String(raw.itemId ?? '')
    const itemName =
      isEdit && activity !== undefined
        ? activity.item.name
        : (itemOptions.find((option) => option.value === itemId)?.label ?? '')
    if (itemId === '') {
      setError('请选择商品后再提交')
      return
    }

    const seckillPrice = String(raw.seckillPrice ?? '').trim()
    if (!PRICE_PATTERN.test(seckillPrice) || Number(seckillPrice) <= 0) {
      setError('秒杀价必须为大于 0 的金额，最多两位小数')
      return
    }

    // 库存锁定(进行中 / 已结束)时沿用活动原库存,不允许表单值绕过禁用态改动库存
    let totalStock: number
    if (stockLocked && activity !== undefined) {
      totalStock = activity.totalStock
    } else {
      const rawStock = String(raw.totalStock ?? '').trim()
      if (!NON_NEGATIVE_INTEGER_PATTERN.test(rawStock)) {
        setError('活动库存必须为不小于 0 的整数')
        return
      }
      totalStock = Number(rawStock)
    }

    const rawLimit = String(raw.purchaseLimit ?? '').trim()
    if (!NON_NEGATIVE_INTEGER_PATTERN.test(rawLimit) || Number(rawLimit) < 1) {
      setError('每人限购必须为不小于 1 的整数')
      return
    }
    const purchaseLimit = Number(rawLimit)

    const startAt = fromDateTimeInputValue(String(raw.startAt ?? ''))
    if (startAt === null) {
      setError('请选择开始时间')
      return
    }
    const endAt = fromDateTimeInputValue(String(raw.endAt ?? ''))
    if (endAt === null) {
      setError('请选择结束时间')
      return
    }
    if (Date.parse(startAt) >= Date.parse(endAt)) {
      setError('结束时间必须晚于开始时间')
      return
    }

    // 冲突校验先于写开关:重叠即阻止提交,不静默覆盖、不发起写请求
    const conflict = findSeckillTimeConflict({ startAt, endAt }, activities, activity?.actId)
    if (conflict !== undefined) {
      setError(describeSeckillTimeConflict(conflict))
      return
    }

    onSubmit(
      {
        ...(isEdit && activity !== undefined ? { actId: activity.actId } : {}),
        itemId,
        itemName,
        seckillPrice,
        totalStock,
        purchaseLimit,
        startAt,
        endAt,
      },
      context,
    )
  }

  return (
    <section aria-label={title} data-testid="seckill-editor">
      <SectionTitle>{title}</SectionTitle>
      <p style={hintStyle}>
        活动库存独立分配（D22）：本页只调整活动库存，不影响商品库存与商品页正常售价。
      </p>

      <Form
        intentKey={key}
        initialValues={initialValues}
        onValuesChange={(_changed, values) => setCurrentValues(values as EditorValues)}
        onFinish={(values, context) => handleFinish(values as EditorValues, context)}
      >
        {isEdit && activity !== undefined ? (
          <Form.Item label="商品" style={fieldStyle}>
            <input
              aria-label="商品"
              value={activity.item.name}
              readOnly
              disabled
              style={disabledInputStyle}
            />
          </Form.Item>
        ) : (
          <Form.Item name="itemId" label="商品" style={fieldStyle}>
            <select aria-label="商品" style={inputStyle}>
              <option value="">请选择商品</option>
              {itemOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Form.Item>
        )}

        {!isEdit && itemOptions.length === 0 ? (
          <p style={lockReasonStyle}>
            暂无可选商品：契约没有商品选择端点，新建活动以既有活动中的商品为源。
          </p>
        ) : null}

        <Form.Item name="seckillPrice" label="秒杀价" style={fieldStyle}>
          <input
            aria-label="秒杀价"
            inputMode="decimal"
            placeholder="如 99.00"
            autoComplete="off"
            style={inputStyle}
          />
        </Form.Item>

        <Form.Item name="totalStock" label="活动库存" style={fieldStyle}>
          <input
            aria-label="活动库存"
            inputMode="numeric"
            disabled={stockLocked}
            aria-describedby={stockLocked ? 'seckill-stock-lock-reason' : undefined}
            style={stockLocked ? disabledInputStyle : inputStyle}
          />
        </Form.Item>
        {stockLockReason !== null ? (
          <p id="seckill-stock-lock-reason" data-testid="seckill-stock-lock-reason" style={lockReasonStyle}>
            {stockLockReason}
          </p>
        ) : null}

        <Form.Item name="purchaseLimit" label="每人限购" style={fieldStyle}>
          <input aria-label="每人限购" inputMode="numeric" style={inputStyle} />
        </Form.Item>

        <Form.Item name="startAt" label="开始时间" style={fieldStyle}>
          <input aria-label="开始时间" type="datetime-local" style={inputStyle} />
        </Form.Item>

        <Form.Item name="endAt" label="结束时间" style={fieldStyle}>
          <input aria-label="结束时间" type="datetime-local" style={inputStyle} />
        </Form.Item>

        {error !== null ? (
          <p role="alert" data-testid="seckill-editor-error" style={errorStyle}>
            {error}
          </p>
        ) : null}

        <div style={actionsStyle}>
          <button type="submit" style={primaryButtonStyle}>
            保存活动
          </button>
          <button type="button" onClick={onCancel} style={secondaryButtonStyle}>
            取消
          </button>
        </div>
      </Form>
    </section>
  )
}

export default SeckillActivityEditor