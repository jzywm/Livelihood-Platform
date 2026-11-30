import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  COUNTDOWN_ENDED_TEXT,
  COUNTDOWN_UNAVAILABLE_TEXT,
  createServerClock,
  formatRemaining,
  parseIsoMs,
} from './countdown'

/**
 * P-11 倒计时单测(任务 3.1;R15 / R9:本机未起后端,「把设备时钟改快 10 分钟」用本文件等价覆盖)。
 *
 * 覆盖口径:
 * 1. 剩余时间 = 服务端 `serverTime` 锚点 + **本地单调经过时间**;
 * 2. 设备墙上时钟拨快 10 分钟 / 往回拨 1 小时,剩余时间只按单调经过时间减少、绝不增大;
 * 3. 服务端时间缺失 / 不可解析 → 「倒计时待同步」,不拿设备时钟顶替。
 */

const SERVER_TIME = '2026-11-11T00:30:00Z'
const END_AT = '2026-11-11T02:00:00Z'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('剩余时长格式化', () => {
  it('HH:MM:SS,向下取整到秒,负值与不足一秒都是 00:00:00', () => {
    expect(formatRemaining(600_000)).toBe('00:10:00')
    expect(formatRemaining(3_661_000)).toBe('01:01:01')
    expect(formatRemaining(999)).toBe('00:00:00')
    expect(formatRemaining(-5_000)).toBe('00:00:00')
  })

  it('ISO 解析失败返回 null,不猜时间', () => {
    expect(parseIsoMs(SERVER_TIME)).toBe(Date.parse(SERVER_TIME))
    expect(parseIsoMs('not-a-time')).toBeNull()
    expect(parseIsoMs('')).toBeNull()
    expect(parseIsoMs(undefined)).toBeNull()
  })
})

describe('倒计时以服务端时间为基准(R15)', () => {
  it('载入后把设备时钟拨快 10 分钟,剩余时间只按单调经过时间减少', () => {
    vi.useFakeTimers()
    const monotonic = { value: 1_000 }
    const clock = createServerClock(SERVER_TIME, { monotonic: () => monotonic.value })
    expect(clock).not.toBeNull()

    expect(clock?.countdown(undefined, END_AT).remainingMs).toBe(90 * 60 * 1000)

    // 设备时钟拨快 10 分钟:如果拿墙上时钟当基准,剩余会直接少 10 分钟
    vi.setSystemTime(new Date('2026-11-11T00:40:00Z'))
    expect(clock?.countdown(undefined, END_AT).remainingMs).toBe(90 * 60 * 1000)

    // 只有单调经过时间推进才减少
    monotonic.value += 30_000
    expect(clock?.countdown(undefined, END_AT).remainingMs).toBe(90 * 60 * 1000 - 30_000)
  })

  it('设备时钟往回拨 1 小时,剩余时间不会增大', () => {
    vi.useFakeTimers()
    const monotonic = { value: 5_000 }
    const clock = createServerClock(SERVER_TIME, { monotonic: () => monotonic.value })

    monotonic.value += 60_000
    const before = clock?.countdown(undefined, END_AT).remainingMs
    expect(before).toBe(90 * 60 * 1000 - 60_000)

    vi.setSystemTime(new Date('2026-11-10T23:30:00Z'))
    expect(clock?.countdown(undefined, END_AT).remainingMs).toBe(before)
  })

  it('默认(生产)单调源不用墙上时钟:拨快 Date.now 剩余时间不变', () => {
    // 不启用假定时器,保持真实 performance.now();只把 Date.now 往后拨
    const realNow = Date.now
    const clock = createServerClock(SERVER_TIME)
    const before = clock?.countdown(undefined, END_AT).remainingMs ?? 0
    expect(before).toBeGreaterThan(89 * 60 * 1000)

    const spy = vi.spyOn(Date, 'now').mockReturnValue(realNow() + 10 * 60 * 1000)
    const after = clock?.countdown(undefined, END_AT).remainingMs ?? 0

    // 若用 Date.now 当基准,after 会比 before 少 10 分钟;这里只允许真实经过的毫秒级误差
    expect(before - after).toBeLessThan(1_000)
    expect(after).toBeGreaterThan(89 * 60 * 1000)
    spy.mockRestore()
  })

  it('阶段与文案:距开抢 / 距结束 / 已结束,最后一分钟高亮', () => {
    const upcoming = createServerClock('2026-11-11T00:00:00Z', { monotonic: () => 0 })
    expect(
      upcoming?.countdown('2026-11-11T00:10:00Z', '2026-11-11T00:20:00Z'),
    ).toEqual({
      phase: 'upcoming',
      remainingMs: 600_000,
      text: '距开抢 00:10:00',
      urgent: false,
    })

    const ongoing = createServerClock('2026-11-11T00:15:00Z', { monotonic: () => 0 })
    expect(ongoing?.countdown('2026-11-11T00:10:00Z', '2026-11-11T00:20:00Z')).toEqual({
      phase: 'ongoing',
      remainingMs: 300_000,
      text: '距结束 00:05:00',
      urgent: false,
    })

    const urgent = createServerClock('2026-11-11T00:19:30Z', { monotonic: () => 0 })
    expect(urgent?.countdown('2026-11-11T00:10:00Z', '2026-11-11T00:20:00Z')).toEqual({
      phase: 'ongoing',
      remainingMs: 30_000,
      text: '距结束 00:00:30',
      urgent: true,
    })

    const ended = createServerClock('2026-11-11T00:20:00Z', { monotonic: () => 0 })
    expect(ended?.countdown('2026-11-11T00:10:00Z', '2026-11-11T00:20:00Z')).toEqual({
      phase: 'ended',
      remainingMs: 0,
      text: COUNTDOWN_ENDED_TEXT,
      urgent: false,
    })
  })

  it('服务端时间不可解析:不建时钟(页面落「倒计时待同步」而不是设备时钟)', () => {
    expect(createServerClock('not-a-time')).toBeNull()
    expect(createServerClock(undefined)).toBeNull()

    const clock = createServerClock(SERVER_TIME, { monotonic: () => 0 })
    expect(clock?.countdown(undefined, 'not-a-time')).toEqual({
      phase: 'unknown',
      remainingMs: null,
      text: COUNTDOWN_UNAVAILABLE_TEXT,
      urgent: false,
    })
  })

  it('reanchor 用新一次详情的 serverTime 重建锚点;不可解析时保留旧锚点', () => {
    const monotonic = { value: 0 }
    const clock = createServerClock(SERVER_TIME, { monotonic: () => monotonic.value })
    monotonic.value += 60_000
    expect(clock?.serverNowMs()).toBe(Date.parse(SERVER_TIME) + 60_000)

    // 服务端说「现在还是 00:30:00」:漂移被收回,单调读数重新锚定
    expect(clock?.reanchor(SERVER_TIME)).toBe(true)
    expect(clock?.serverNowMs()).toBe(Date.parse(SERVER_TIME))

    monotonic.value += 1_000
    expect(clock?.serverNowMs()).toBe(Date.parse(SERVER_TIME) + 1_000)

    // 不可解析的新值不影响旧锚点
    expect(clock?.reanchor('not-a-time')).toBe(false)
    expect(clock?.serverNowMs()).toBe(Date.parse(SERVER_TIME) + 1_000)
  })
})
