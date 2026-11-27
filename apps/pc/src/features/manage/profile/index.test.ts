/**
 * 特征模块统一出口的冒烟用例(openspec 变更 add-manage-backoffice-pages · 任务 1.2 / 2.1)。
 *
 * 页面只从本目录取数据注入层与表单件;统一出口一旦漏导出,页面会在编译期失败,
 * 但「导出被换错模块」不会——这里用同一性断言锁住「默认导出仍是数据层」与两个表单件可达。
 */
import { describe, expect, it } from 'vitest'
import * as feature from './index'
import { useMerchantProfile } from './data'

describe('features/manage/profile 统一出口', () => {
  it('默认导出与写函数、两个维护表单件都从统一出口可达', () => {
    expect(feature.default).toBe(useMerchantProfile)
    expect(feature.useMerchantProfile).toBe(useMerchantProfile)
    expect(typeof feature.saveMerchantProfile).toBe('function')
    expect(typeof feature.savePriceList).toBe('function')
    expect(typeof feature.ArchiveForm).toBe('function')
    expect(typeof feature.PriceListEditor).toBe('function')
    expect(typeof feature.buildMerchantProfileUpdate).toBe('function')
  })
})