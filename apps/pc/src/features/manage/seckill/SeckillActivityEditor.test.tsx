/**
 * 秒杀活动表单用例(openspec 变更 add-manage-backoffice-pages · 任务 6.1 / 6.2)。
 *
 * 覆盖两个验收点:
 * - 6.1 / spec Scenario「进行中活动不可改库存」:进行中活动的库存输入禁用,且字段旁有原因文案;
 *   预告活动可编辑(对照组,防止「所有活动都被禁用」也能过);
 * - 6.2 / spec Scenario「时间重叠被拒绝」:与既有活动完全重叠时阻止提交并提示;
 *   相邻端点(左闭右开)不视为重叠,允许提交;结束时间不晚于开始时间也阻止提交。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { SeckillActivityEditor } from './SeckillActivityEditor'
import type { SeckillActivity } from './data'

type EditorProps = ComponentProps<typeof SeckillActivityEditor>

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** 契约活动工厂:区间按 UTC,表单按东八区展示与回填 */
function makeActivity(overrides: Partial<SeckillActivity> = {}): SeckillActivity {
  return {
    actId: 'act_ongoing',
    item: {
      itemId: 'item_1',
      name: '有机复合肥',
      category: '农资',
      price: '168.50',
      unit: '袋',
      supplierName: '张*农资',
      creditScore: 92,
      traceComplete: true,
    },
    seckillPrice: '99.00',
    totalStock: 100,
    remainingStock: 37,
    soldRatio: 0.63,
    purchaseLimit: 2,
    status: 'ONGOING',
    startAt: '2026-11-11T00:00:00Z',
    endAt: '2026-11-11T02:00:00Z',
    ...overrides,
  }
}

const ONGOING = makeActivity()
const UPCOMING = makeActivity({
  actId: 'act_upcoming',
  status: 'UPCOMING',
  startAt: '2026-11-12T00:00:00Z',
  endAt: '2026-11-12T02:00:00Z',
})

/** 以既有活动为冲突基线渲染表单 */
function renderEditor(
  props: {
    readonly mode?: EditorProps['mode']
    readonly activity?: SeckillActivity
    readonly activities?: readonly SeckillActivity[]
    readonly onSubmit?: (draft: unknown, context: unknown) => void
  } = {},
) {
  const onSubmit = props.onSubmit ?? vi.fn()
  const onCancel = vi.fn()
  render(
    <SeckillActivityEditor
      mode={props.mode ?? 'create'}
      activity={props.activity}
      activities={props.activities ?? [ONGOING, UPCOMING]}
      onSubmit={onSubmit}
      onCancel={onCancel}
    />,
  )
  return { onSubmit, onCancel }
}

/** 填写新建表单:商品 / 秒杀价 / 库存 / 限购 / 区间 */
function fillCreateForm(range: { startAt: string; endAt: string }): void {
  fireEvent.change(screen.getByLabelText('商品'), { target: { value: 'item_1' } })
  fireEvent.change(screen.getByLabelText('秒杀价'), { target: { value: '88.00' } })
  fireEvent.change(screen.getByLabelText('活动库存'), { target: { value: '50' } })
  fireEvent.change(screen.getByLabelText('每人限购'), { target: { value: '2' } })
  fireEvent.change(screen.getByLabelText('开始时间'), { target: { value: range.startAt } })
  fireEvent.change(screen.getByLabelText('结束时间'), { target: { value: range.endAt } })
}

describe('进行中活动不可改库存(spec Scenario「进行中活动不可改库存」)', () => {
  it('进行中活动:库存输入禁用,并说明「进行中的活动不允许调整活动库存」', () => {
    renderEditor({ mode: 'edit', activity: ONGOING })

    const stock = screen.getByLabelText('活动库存') as HTMLInputElement
    expect(stock.disabled).toBe(true)
    // 输入已回填活动原库存,但不可编辑
    expect(stock.value).toBe('100')
    expect(screen.getByTestId('seckill-stock-lock-reason').textContent).toContain('进行中')
    expect(screen.getByTestId('seckill-stock-lock-reason').textContent).toContain('库存不可修改')
  })

  it('预告活动:库存输入可编辑(对照,防止禁用规则被写成「一律禁用」)', () => {
    renderEditor({ mode: 'edit', activity: UPCOMING })

    const stock = screen.getByLabelText('活动库存') as HTMLInputElement
    expect(stock.disabled).toBe(false)
    expect(screen.queryByTestId('seckill-stock-lock-reason')).toBeNull()
  })
})

describe('时间区间冲突校验(spec Scenario「时间重叠被拒绝」)', () => {
  it('与既有活动完全重叠:阻止提交并提示冲突活动,不调用 onSubmit', async () => {
    const { onSubmit } = renderEditor()
    // 既有活动东八区 08:00 ~ 10:00;候选填同一区间
    fillCreateForm({ startAt: '2026-11-11T08:00', endAt: '2026-11-11T10:00' })

    fireEvent.click(screen.getByRole('button', { name: '保存活动' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('重叠')
    expect(alert.textContent).toContain('有机复合肥')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('相邻端点不算重叠:候选开始 = 既有结束 → 允许提交', async () => {
    const { onSubmit } = renderEditor()
    // 既有活动 08:00 ~ 10:00;候选从 10:00 开始(左闭右开,可衔接)
    fillCreateForm({ startAt: '2026-11-11T10:00', endAt: '2026-11-11T12:00' })

    fireEvent.click(screen.getByRole('button', { name: '保存活动' }))

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1)
    })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        itemId: 'item_1',
        seckillPrice: '88.00',
        totalStock: 50,
        purchaseLimit: 2,
        startAt: '2026-11-11T02:00:00.000Z',
        endAt: '2026-11-11T04:00:00.000Z',
      }),
      // 意图键由 useIntentKey 给出并随上下文透传(D6)
      expect.objectContaining({ intentKey: expect.stringMatching(/^manage\.seckill:/) }),
    )
  })

  it('结束时间不晚于开始时间:阻止提交并提示顺序错误', async () => {
    const { onSubmit } = renderEditor()
    fillCreateForm({ startAt: '2026-11-13T10:00', endAt: '2026-11-13T10:00' })

    fireEvent.click(screen.getByRole('button', { name: '保存活动' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('结束时间必须晚于开始时间')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('编辑自己不作冲突来源:活动与自己同区间可提交(排除自身)', async () => {
    const { onSubmit } = renderEditor({
      mode: 'edit',
      activity: UPCOMING,
      // 基线里只有它自己
      activities: [UPCOMING],
    })

    fireEvent.click(screen.getByRole('button', { name: '保存活动' }))

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1)
    })
  })

  it('编辑活动改动时间后与另一既有活动重叠:同样阻止提交并提示', async () => {
    const { onSubmit } = renderEditor({
      mode: 'edit',
      activity: UPCOMING,
      activities: [UPCOMING, ONGOING],
    })

    // 把预告活动的时间改到与进行中活动重叠(东八区 08:00 ~ 10:00)
    fireEvent.change(screen.getByLabelText('开始时间'), { target: { value: '2026-11-11T08:00' } })
    fireEvent.change(screen.getByLabelText('结束时间'), { target: { value: '2026-11-11T10:00' } })
    fireEvent.click(screen.getByRole('button', { name: '保存活动' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('重叠')
    expect(alert.textContent).toContain('有机复合肥')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('缺商品 / 秒杀价非法:提交前给出可理解的原因,不发请求', async () => {
    const { onSubmit } = renderEditor()

    fireEvent.click(screen.getByRole('button', { name: '保存活动' }))
    expect((await screen.findByRole('alert')).textContent).toContain('请选择商品')

    fireEvent.change(screen.getByLabelText('商品'), { target: { value: 'item_1' } })
    fireEvent.change(screen.getByLabelText('秒杀价'), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('活动库存'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: '保存活动' }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('秒杀价必须为大于 0 的金额')
    })
    expect(onSubmit).not.toHaveBeenCalled()
  })
})