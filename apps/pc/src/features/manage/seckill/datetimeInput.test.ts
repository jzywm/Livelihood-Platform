/**
 * 时间输入转换用例(openspec 变更 add-manage-backoffice-pages · 任务 6.2)。
 *
 * 契约是 UTC ISO,页面输入是东八区 `datetime-local`;这里锁定两者互转,
 * 避免冲突校验因时区偏移而放过重叠或误报相邻。
 */
import { describe, expect, it } from 'vitest'
import { fromDateTimeInputValue, toDateTimeInputValue } from './datetimeInput'

describe('datetime-local 与契约 ISO 互转(东八区固定 +08:00)', () => {
  it('ISO → 输入值:UTC 00:00 展示为东八区 08:00', () => {
    expect(toDateTimeInputValue('2026-11-11T00:00:00Z')).toBe('2026-11-11T08:00')
  })

  it('输入值 → ISO:东八区 08:00 换算为 UTC 00:00', () => {
    expect(fromDateTimeInputValue('2026-11-11T08:00')).toBe('2026-11-11T00:00:00.000Z')
  })

  it('往返一致:展示后再提交得到同一时刻', () => {
    const iso = '2026-11-11T02:30:00Z'
    const input = toDateTimeInputValue(iso)

    expect(input).toBe('2026-11-11T10:30')
    // 往返后毫秒精度与字面量写法可能不同,比较时间点而非字符串
    expect(Date.parse(fromDateTimeInputValue(input) ?? '')).toBe(Date.parse(iso))
  })

  it('空值 / 非法值降级为空串,不抛错也不显示占位符', () => {
    expect(toDateTimeInputValue(undefined)).toBe('')
    expect(toDateTimeInputValue('不是时间')).toBe('')
  })

  it('非法输入返回 null,交给表单提示必填 / 顺序错误', () => {
    expect(fromDateTimeInputValue('')).toBeNull()
    expect(fromDateTimeInputValue('2026-11-11 08:00')).toBeNull()
  })

  it('不存在的日期不静默进位:2026-02-31 不能被规范化为 3 月 3 日', () => {
    expect(fromDateTimeInputValue('2026-02-31T08:00')).toBeNull()
  })

  it('非法月份拒绝:2026-13-01 返回 null', () => {
    expect(fromDateTimeInputValue('2026-13-01T08:00')).toBeNull()
  })
})