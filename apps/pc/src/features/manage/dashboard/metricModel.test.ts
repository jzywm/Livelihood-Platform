/**
 * 工作台指标口径用例(openspec 变更 add-manage-backoffice-pages · 任务 4.1 / 4.2)。
 *
 * 覆盖:
 * - 证照临期阈值 `LICENSE_EXPIRING_DAYS = 30` 的边界(`≤ 30` 临期、`31` 不临期、已过期仍临期);
 * - 订单状态枚举取自契约实际值(`PAID` / `PENDING_ACCEPTANCE`),下钻路径带 `status` 查询键;
 * - 计数为 0 的待办返回 `null`(整卡不渲染),而信用分 0 分仍返回展示值——
 *   这是「未渲染」与「渲染了但为 0」可区分的口径来源。
 */
import { describe, expect, it } from 'vitest'
import { MANAGE_LICENSE_PATH, MANAGE_ORDERS_PATH, MANAGE_PROFILE_PATH } from '../../../routes/paths'
import {
  DASHBOARD_DRILLDOWN,
  LICENSE_EXPIRING_DAYS,
  ORDER_STATUS_QUERY_KEY,
  PENDING_ACCEPTANCE_STATUS,
  PENDING_SHIPMENT_STATUS,
  creditScorePresentation,
  daysUntilValidTo,
  isLicenseExpiring,
  licenseExpiringPresentation,
  ordersDrilldownPath,
  pendingAcceptancePresentation,
  pendingShipmentPresentation,
} from './metricModel'
import type { MerchantArchiveDetail, MyCreditScore } from './metricModel'

/** 固定「今天」:2026-11-23(本地日历日),避免用例随真实日期漂移 */
const TODAY = new Date(2026, 10, 23)

/** 造一份最小可用的档案(只填临期判定用到的字段) */
const archiveWithLicense = (validTo?: string): MerchantArchiveDetail => ({
  archive: {
    merchantId: 'm_1',
    name: '张*农资',
    category: '农资',
    creditScore: 92,
    ...(validTo === undefined ? {} : { license: { validTo } }),
  },
})

/** 信用分样本(score 可变,用于验证 0 分照常渲染) */
const scoreOf = (score: number): MyCreditScore => ({
  subjectId: 'm_1',
  subjectType: 'MERCHANT',
  score,
  dims: [{ name: '基础合规', weight: 1, score }],
  updatedAt: '2026-11-23T00:00:00Z',
})

/** 从下钻地址里取 pathname 与查询参数(用标准 URL 解析,不手拆字符串) */
const parseTarget = (target: string) => new URL(target, 'https://example.test')

describe('证照临期口径(tasks 4.1;父 agent 裁决 LICENSE_EXPIRING_DAYS = 30)', () => {
  it('阈值常量为 30 天', () => {
    expect(LICENSE_EXPIRING_DAYS).toBe(30)
  })

  it('到期日 - 今天 = 30 天 → 临期(边界含等号)', () => {
    expect(daysUntilValidTo('2026-12-23', TODAY)).toBe(30)
    expect(isLicenseExpiring('2026-12-23', TODAY)).toBe(true)
  })

  it('到期日 - 今天 = 31 天 → 不临期', () => {
    expect(daysUntilValidTo('2026-12-24', TODAY)).toBe(31)
    expect(isLicenseExpiring('2026-12-24', TODAY)).toBe(false)
  })

  it('已过期(差值为负)仍满足 ≤ 30 天,按临期处理', () => {
    expect(daysUntilValidTo('2026-11-01', TODAY)).toBe(-22)
    expect(isLicenseExpiring('2026-11-01', TODAY)).toBe(true)
  })

  it('有效期缺失或不是 YYYY-MM-DD 时不判临期(不猜)', () => {
    expect(daysUntilValidTo(undefined, TODAY)).toBeNull()
    expect(isLicenseExpiring(undefined, TODAY)).toBe(false)
    expect(isLicenseExpiring('2026/12/23', TODAY)).toBe(false)
  })

  it('临期档案的展示值为 1 张,副信息带到期日;不临期则不渲染', () => {
    const expiring = licenseExpiringPresentation(archiveWithLicense('2026-12-23'), TODAY)
    expect(expiring).toEqual({ value: '1', unit: '张', hint: '营业执照有效期至 2026-12-23' })

    expect(licenseExpiringPresentation(archiveWithLicense('2027-12-23'), TODAY)).toBeNull()
    expect(licenseExpiringPresentation(archiveWithLicense(), TODAY)).toBeNull()
  })
})

describe('待办下钻口径(tasks 4.2)', () => {
  it('订单状态取契约实际枚举值:待发货 = PAID,待验收 = PENDING_ACCEPTANCE', () => {
    // 依据:`services/trade/docs/openapi.yaml:922-928` 状态机;生成物 `trade.d.ts:1228`
    expect(PENDING_SHIPMENT_STATUS).toBe('PAID')
    expect(PENDING_ACCEPTANCE_STATUS).toBe('PENDING_ACCEPTANCE')
  })

  it('待发货下钻 = 订单页 + status=PAID', () => {
    const target = parseTarget(DASHBOARD_DRILLDOWN.pendingShipment)
    expect(target.pathname).toBe(MANAGE_ORDERS_PATH)
    expect(target.searchParams.get(ORDER_STATUS_QUERY_KEY)).toBe(PENDING_SHIPMENT_STATUS)
    expect(target.searchParams.get('status')).toBe('PAID')
  })

  it('待验收下钻 = 订单页 + status=PENDING_ACCEPTANCE', () => {
    const target = parseTarget(DASHBOARD_DRILLDOWN.pendingAcceptance)
    expect(target.pathname).toBe(MANAGE_ORDERS_PATH)
    expect(target.searchParams.get('status')).toBe('PENDING_ACCEPTANCE')
  })

  it('订单下钻地址由状态值构造,查询键固定为 status', () => {
    expect(ordersDrilldownPath('SHIPPED')).toBe(`${MANAGE_ORDERS_PATH}?status=SHIPPED`)
  })

  it('证照临期 → 证照页;信用分 → 档案页(均不带查询串)', () => {
    expect(DASHBOARD_DRILLDOWN.license).toBe(MANAGE_LICENSE_PATH)
    expect(DASHBOARD_DRILLDOWN.credit).toBe(MANAGE_PROFILE_PATH)
    expect(DASHBOARD_DRILLDOWN.license).not.toContain('?')
    expect(DASHBOARD_DRILLDOWN.credit).not.toContain('?')
  })
})

describe('计数为 0 的待办不渲染 vs 0 分信用分照常渲染', () => {
  it('待发货 / 待验收计数为 0 返回 null(整卡不渲染),> 0 返回计数值', () => {
    expect(pendingShipmentPresentation(0)).toBeNull()
    expect(pendingAcceptancePresentation(0)).toBeNull()
    expect(pendingShipmentPresentation(-1)).toBeNull()

    expect(pendingShipmentPresentation(3)).toEqual({
      value: '3',
      unit: '单',
      hint: '已付款、等待发货的订单',
    })
    expect(pendingAcceptancePresentation(2)?.value).toBe('2')
  })

  it('信用分 0 分仍返回展示值「0」(不是待办计数,不触发隐藏)', () => {
    expect(creditScorePresentation(scoreOf(0))).toEqual({
      value: '0',
      unit: '分',
      hint: '当前登录主体的信用分',
    })
    expect(creditScorePresentation(scoreOf(92)).value).toBe('92')
  })
})
