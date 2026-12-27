/**
 * P-07 对话内推荐逻辑层单测（任务 3.2 / 契约 v1.3.0）。
 *
 * 页面级用例已验证「带 `recommendations` 时直接渲染、不再请求 AS-4」；
 * 这里直接锁住 `useAssistantRecommend.load` 的守卫与回退上下文解析，
 * 防止后续改动把守卫删掉后页面仍能通过（异步回调绕过）而单测无感。
 */

import { describe, expect, it, vi } from 'vitest'
import type { AssistantMessage } from './assistant-chat'
import type { ChatActionFrame } from './action-frame'
import type { RecommendResult } from './recommend'
import {
  firstRecommendContext,
  readRecommendContext,
  useAssistantRecommend,
} from './recommend'

const baseMessage = (overrides: Partial<AssistantMessage> = {}): AssistantMessage => ({
  id: 'assistant-1',
  role: 'assistant',
  text: '应答',
  actions: [],
  ...overrides,
})

const recommendFrame = (params?: ChatActionFrame['params']): ChatActionFrame =>
  params === undefined
    ? { type: 'RECOMMEND', title: '为您推荐' }
    : { type: 'RECOMMEND', title: '为您推荐', params }

describe('readRecommendContext（兼容回退路径的上下文解析）', () => {
  it('读取契约 RecommendRequest 的五个字段，缺省字段不补造', () => {
    expect(
      readRecommendContext(
        recommendFrame({
          category: '食材',
          keyword: '大米',
          budgetMin: 10,
          budgetMax: 100,
          trustedOnly: true,
        }),
      ),
    ).toEqual({
      category: '食材',
      keyword: '大米',
      budgetMin: 10,
      budgetMax: 100,
      trustedOnly: true,
    })
    expect(readRecommendContext(recommendFrame({ category: '食材' }))).toEqual({ category: '食材' })
  })

  it('空白字符串/非有限数字/非布尔值不算可执行上下文', () => {
    expect(
      readRecommendContext(
        recommendFrame({
          category: '   ',
          keyword: '',
          budgetMin: Number.NaN,
          budgetMax: Number.POSITIVE_INFINITY,
          trustedOnly: 'yes' as unknown as boolean,
        }),
      ),
    ).toBeNull()
    expect(readRecommendContext(recommendFrame({}))).toBeNull()
  })

  it('非 RECOMMEND 帧、无 params 或 params 不是对象时返回 null', () => {
    expect(
      readRecommendContext({ type: 'FAQ', title: '常见问题', params: { category: '食材' } }),
    ).toBeNull()
    expect(readRecommendContext(recommendFrame())).toBeNull()
    expect(
      readRecommendContext({
        type: 'RECOMMEND',
        title: '为您推荐',
        params: null as unknown as Record<string, unknown>,
      }),
    ).toBeNull()
  })

  it('firstRecommendContext 跳过非推荐帧，取第一个带上下文的 RECOMMEND 帧', () => {
    expect(
      firstRecommendContext([
        { type: 'FAQ', title: '常见问题', params: { category: '食材' } },
        recommendFrame(),
        recommendFrame({ keyword: '大米' }),
        recommendFrame({ category: '食材' }),
      ]),
    ).toEqual({ keyword: '大米' })
    expect(firstRecommendContext([recommendFrame()])).toBeNull()
  })
})

describe('useAssistantRecommend（主路径守卫与在途去重）', () => {
  it('应答已带 recommendations 时 load 不发 AS-4（空数组与非空数组都一样）', async () => {
    const fetchRecommend = vi.fn()
    const { regions, load } = useAssistantRecommend(fetchRecommend)
    const frame = recommendFrame({ category: '食材', keyword: '大米' })

    const empty = baseMessage({ id: 'assistant-empty', recommendations: [], actions: [frame] })
    await load(empty)
    const filled = baseMessage({
      id: 'assistant-filled',
      recommendations: [
        {
          itemId: 'item_food_soy_010',
          name: '酿造生抽 1.8L',
          price: 26.9,
          creditScore: 84,
          traceComplete: true,
          reasons: ['品类：食材'],
        },
      ],
      actions: [frame],
    })
    await load(filled)

    expect(fetchRecommend).not.toHaveBeenCalled()
    expect(regions.value).toEqual({})
  })

  it('同一条应答请求在途时不重复发，完成后只保留一份结果', async () => {
    let resolveFetch!: (result: RecommendResult) => void
    const fetchRecommend = vi.fn(
      () =>
        new Promise<RecommendResult>((resolve) => {
          resolveFetch = resolve
        }),
    )
    const { regions, load } = useAssistantRecommend(fetchRecommend)
    const message = baseMessage({ actions: [recommendFrame({ category: '食材' })] })

    const first = load(message)
    expect(fetchRecommend).toHaveBeenCalledTimes(1)
    expect(regions.value[message.id]?.state).toBe('loading')

    // 在途时再次触发（如页面重复回调）不应发出第二次请求
    await load(message)
    expect(fetchRecommend).toHaveBeenCalledTimes(1)

    resolveFetch({ candidates: [], insufficient: false })
    await first
    expect(regions.value[message.id]?.state).toBe('ready')
    expect(regions.value[message.id]?.result).toEqual({ candidates: [], insufficient: false })
  })
})
