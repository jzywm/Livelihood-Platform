/**
 * P-12 纯逻辑单测(任务 3.2):金额口径、收货信息、支付模拟文案。
 *
 * 重点不是「能不能格式化」,而是两条验收口径:
 * - 金额只来自服务端 `OrderDetail.totalAmount`,不能用 `单价 × 数量` 覆盖(P-02);
 * - 支付文案必须含「模拟」,且 `simulated≠true` 时不得说成模拟成功。
 */

import { describe, expect, it } from 'vitest'
import type { ItemDetail, OrderDetail, PayResult, SkuView } from './confirm-data'
import {
  AMOUNT_PENDING_TEXT,
  ORDER_QTY,
  SIMULATED_PAYMENT_LABEL,
  SIMULATED_PAYMENT_NOTE,
  formatDateTime,
  formatMoney,
  selectConfirmSku,
  toOrderAmountView,
  toOrderItemView,
  toPayResultText,
} from './confirm-logic'
import {
  RECEIVER_ADDRESS_REQUIRED,
  RECEIVER_NAME_REQUIRED,
  RECEIVER_PHONE_INVALID,
  RECEIVER_PHONE_REQUIRED,
  RECEIVER_STORAGE_KEY,
  clearStoredReceiver,
  emptyReceiver,
  loadStoredReceiver,
  readReceiverInputValue,
  saveStoredReceiver,
  validateReceiver,
} from './receiver'
import type { ReceiverStorage } from './receiver'

/** 内存存储:不碰真实 uni storage,断言键名与内容的完整往返 */
const memoryStorage = (initial: Record<string, string> = {}): ReceiverStorage & {
  readonly data: Map<string, string>
} => {
  const data = new Map<string, string>(Object.entries(initial))
  return {
    data,
    get: (key) => data.get(key) ?? null,
    set: (key, value) => {
      data.set(key, value)
    },
    remove: (key) => {
      data.delete(key)
    },
  }
}

const item = (): ItemDetail => ({
  itemId: 'item_1',
  name: '小麦种子（50kg/袋）',
  category: '农资',
  price: '10.00',
  unit: '袋',
  spec: '50kg/袋',
  supplierName: 'XX农资',
  status: 'LISTED',
})

const sku = (): SkuView => ({
  skuId: 'sku_1',
  spec: '50kg/袋',
  price: '10.00',
  stock: 120,
  available: true,
})

const order = (
  totalAmount = 25,
  receiver: Pick<OrderDetail, 'receiverName' | 'receiverPhone' | 'receiverAddress'> = {},
): OrderDetail => ({
  orderId: 'O-1',
  itemId: 'item_1',
  itemName: '小麦种子（50kg/袋）',
  buyerName: '李*店',
  sellerName: 'XX农资',
  qty: 1,
  totalAmount,
  status: 'PENDING_PAYMENT',
  createdAt: '2026-09-01T10:00:00Z',
  ...receiver,
})

describe('金额:字符串小数原样展示,number 不二次运算', () => {
  it('字符串价格不转 number、不补零(P-02 契约现状)', () => {
    expect(formatMoney('128.00')).toBe('¥128.00')
    expect(formatMoney('0.50')).toBe('¥0.50')
  })

  it('number 金额原样展示', () => {
    expect(formatMoney(2560)).toBe('¥2560')
    expect(formatMoney(25.5)).toBe('¥25.5')
  })

  it('缺失金额给占位符,不伪造 0 元', () => {
    expect(formatMoney(undefined)).toBe('—')
    expect(formatMoney(null)).toBe('—')
    expect(formatMoney('')).toBe('—')
  })

  it('商品单价优先取规格价,没有规格时取商品起售价', () => {
    expect(toOrderItemView(item(), sku())?.priceText).toBe('¥10.00')
    expect(toOrderItemView(item(), null)?.priceText).toBe('¥10.00')
    expect(toOrderItemView(null, sku())).toBeNull()
  })
})

describe('金额来自服务端:订单金额只读 OrderDetail.totalAmount', () => {
  it('订单金额取服务端 totalAmount,不等于单价 × 数量', () => {
    const view = toOrderAmountView(order(25), '¥10.00', ORDER_QTY)
    expect(view.totalAmountText).toBe('¥25')
    expect(view.totalAmountSource).toBe('server')
    // 前端若按 10 × 1 重算,这里会是 ¥10
    expect(view.totalAmountText).not.toBe('¥10')
  })

  it('订单尚未建立时只给占位,不拿前端计算值顶替', () => {
    const view = toOrderAmountView(null, '¥10.00', ORDER_QTY)
    expect(view.totalAmountText).toBe(AMOUNT_PENDING_TEXT)
    expect(view.totalAmountSource).toBe('pending')
  })

  it('金额视图不携带「口径 P-02」这类开发术语', () => {
    const view = toOrderAmountView(order(), '¥10.00', ORDER_QTY)
    // 金额口径只作为内部实现约束,不进入视图模型、不交给模板渲染
    expect(Object.keys(view)).not.toContain('standardText')
    expect(JSON.stringify(view)).not.toContain('口径')
    expect(JSON.stringify(view)).not.toContain('P-02')
  })
})

describe('收货信息:本页采集,三项必填并校验电话格式', () => {
  const VALID_RECEIVER = {
    receiverName: '李四',
    receiverPhone: '13800138000',
    receiverAddress: '河北省石家庄市裕华区 XX 路 88 号',
  }

  it('三项齐备且电话合法:校验通过,返回 trim 后的提交值', () => {
    const view = validateReceiver({
      receiverName: '  李四 ',
      receiverPhone: ' 13800138000 ',
      receiverAddress: ' 河北省石家庄市裕华区 XX 路 88 号 ',
    })
    expect(view.valid).toBe(true)
    expect(view.errors).toEqual({
      receiverName: null,
      receiverPhone: null,
      receiverAddress: null,
    })
    expect(view.value).toEqual(VALID_RECEIVER)
  })

  it('任一项为空:该字段逐项提示必填,其余不误报', () => {
    const empty = validateReceiver({})
    expect(empty.valid).toBe(false)
    expect(empty.errors.receiverName).toBe(RECEIVER_NAME_REQUIRED)
    expect(empty.errors.receiverPhone).toBe(RECEIVER_PHONE_REQUIRED)
    expect(empty.errors.receiverAddress).toBe(RECEIVER_ADDRESS_REQUIRED)

    // 只缺电话:另外两项不报错
    const missingPhone = validateReceiver({ ...VALID_RECEIVER, receiverPhone: '   ' })
    expect(missingPhone.valid).toBe(false)
    expect(missingPhone.errors.receiverName).toBeNull()
    expect(missingPhone.errors.receiverPhone).toBe(RECEIVER_PHONE_REQUIRED)
    expect(missingPhone.errors.receiverAddress).toBeNull()

    // 只缺地址
    const missingAddress = validateReceiver({ ...VALID_RECEIVER, receiverAddress: '' })
    expect(missingAddress.errors.receiverAddress).toBe(RECEIVER_ADDRESS_REQUIRED)
  })

  it('电话格式不合法(位数/字符/前缀)时逐项提示,不用默认值补位', () => {
    expect(validateReceiver({ ...VALID_RECEIVER, receiverPhone: '12345' }).errors.receiverPhone).toBe(
      RECEIVER_PHONE_INVALID,
    )
    expect(
      validateReceiver({ ...VALID_RECEIVER, receiverPhone: '1380013800a' }).errors.receiverPhone,
    ).toBe(RECEIVER_PHONE_INVALID)
    expect(
      validateReceiver({ ...VALID_RECEIVER, receiverPhone: '23800138000' }).errors.receiverPhone,
    ).toBe(RECEIVER_PHONE_INVALID)
    // 校验失败时返回值仍只做 trim,不构造可用值
    expect(validateReceiver({ ...VALID_RECEIVER, receiverPhone: '12345' }).value.receiverPhone).toBe(
      '12345',
    )
  })

  it('输入事件取值兼容小程序 event.detail.value 与 DOM event.target.value', () => {
    expect(readReceiverInputValue({ detail: { value: '李四' } })).toBe('李四')
    expect(readReceiverInputValue({ target: { value: '13800138000' } })).toBe('13800138000')
    expect(readReceiverInputValue({})).toBe('')
    expect(readReceiverInputValue(null)).toBe('')
  })

  it('本地留存:只存三项明文,可往返读写与清除,不混入敏感边界外字段', () => {
    const storage = memoryStorage()

    saveStoredReceiver(VALID_RECEIVER, storage)
    expect(storage.data.has(RECEIVER_STORAGE_KEY)).toBe(true)
    expect(loadStoredReceiver(storage)).toEqual(VALID_RECEIVER)

    const raw = storage.data.get(RECEIVER_STORAGE_KEY) ?? ''
    expect(JSON.parse(raw)).toEqual(VALID_RECEIVER)
    expect(raw).not.toContain('token')
    expect(raw).not.toContain('orderId')

    clearStoredReceiver(storage)
    expect(loadStoredReceiver(storage)).toEqual(emptyReceiver())
  })

  it('本地留存异常形态不猜值:坏 JSON / 非对象 / 非字符串字段一律回空', () => {
    expect(loadStoredReceiver(memoryStorage({ [RECEIVER_STORAGE_KEY]: '{bad json' }))).toEqual(
      emptyReceiver(),
    )
    expect(loadStoredReceiver(memoryStorage({ [RECEIVER_STORAGE_KEY]: '[]' }))).toEqual(
      emptyReceiver(),
    )
    expect(
      loadStoredReceiver(
        memoryStorage({ [RECEIVER_STORAGE_KEY]: JSON.stringify({ receiverName: 123 }) }),
      ),
    ).toEqual(emptyReceiver())
  })
})

describe('规格预选与支付模拟文案', () => {
  it('规格预选:优先 query 指定,其次首个可售,再否则首个', () => {
    const skus = [
      { skuId: 'sku_a', available: false },
      { skuId: 'sku_b', available: true },
    ]
    expect(selectConfirmSku(skus, 'sku_a')?.skuId).toBe('sku_a')
    expect(selectConfirmSku(skus, 'sku_missing')?.skuId).toBe('sku_b')
    expect(selectConfirmSku([], 'sku_a')).toBeNull()
  })

  it('支付区文案含「模拟」且说明无真实通道', () => {
    expect(SIMULATED_PAYMENT_LABEL).toContain('模拟')
    expect(SIMULATED_PAYMENT_NOTE).toContain('模拟')
    expect(SIMULATED_PAYMENT_NOTE).toContain('无真实支付通道')
  })

  it('支付结果以契约 simulated 为准', () => {
    const simulated: PayResult = {
      orderId: 'O-1',
      status: 'PAID',
      paidAt: '2026-09-01T10:10:00Z',
      simulated: true,
    }
    expect(toPayResultText(simulated)).toContain('模拟支付成功')
    expect(toPayResultText(simulated)).toContain('simulated=true')

    const unmarked = { ...simulated, simulated: false } as unknown as PayResult
    expect(toPayResultText(unmarked)).toContain('未标记模拟')
  })

  it('时间按东八区展示(与订单/商品/我的/物流同一口径):10:10Z → 18:10', () => {
    expect(formatDateTime('2026-09-01T10:10:00Z')).toBe('2026-09-01 18:10')
    expect(formatDateTime(undefined)).toBe('—')
  })
})
