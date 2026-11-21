import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { ConfigProvider, theme } from 'antd'
import type { GlobalToken } from 'antd'
import { CREDIT_TIER_DICTIONARY, CREDIT_TIER_THRESHOLDS } from '../../../shared/src/credit'
import type { CreditTier } from '../../../shared/src/credit'
import { StatusErrorIcon, StatusSuccessIcon, StatusWarningIcon } from '../icons'
import { antdTheme } from '../tokens/tokens'
import { CREDIT_TIER_TONE, creditToneColor, creditUntieredColor } from './creditTone'

afterEach(cleanup)

/** 三档期望:语义色档与具名图标逐项固定(图形与色档的唯一登记处) */
const EXPECTED_TONE: Record<CreditTier, { tone: string; Icon: unknown }> = {
  excellent: { tone: 'success', Icon: StatusSuccessIcon },
  good: { tone: 'warning', Icon: StatusWarningIcon },
  risk: { tone: 'error', Icon: StatusErrorIcon },
}

/** 生产主题令牌:主题钩子只在渲染期可取,故用一个不渲染任何节点的探针把 token 交出来 */
const tokenBox: { token?: GlobalToken } = {}

function TokenProbe() {
  const { token } = theme.useToken()
  tokenBox.token = token
  return null
}

describe('creditTone(信用档位 → 语义色 + 图标,唯一一处)', () => {
  it('三档的 tone 与 Icon 映射正确,label 与 shared 字典逐字一致', () => {
    const tiers = Object.keys(CREDIT_TIER_DICTIONARY) as CreditTier[]
    expect(tiers).toHaveLength(3)

    for (const tier of tiers) {
      const spec = CREDIT_TIER_TONE[tier]

      // 档位键自洽:映射表的键与条目内的 tier 一致
      expect(spec.tier).toBe(tier)
      // 语义色档与具名图标逐项相等(图形只来自 ../icons)
      expect(spec.tone).toBe(EXPECTED_TONE[tier].tone)
      expect(spec.Icon).toBe(EXPECTED_TONE[tier].Icon)
      // 中文文案逐字等于 shared 字典(不含本文件自造文案)
      expect(spec.label).toBe(CREDIT_TIER_DICTIONARY[tier].label)
    }

    // 三档各对应一个不同语义色档,不存在两档撞色
    const tones = tiers.map((tier) => CREDIT_TIER_TONE[tier].tone)
    expect(new Set(tones).size).toBe(3)
  })

  it('档位文案只有一处来源:label 逐条等于 CREDIT_TIER_DICTIONARY[tier].label,无第二份文案', () => {
    const tiers = Object.keys(CREDIT_TIER_DICTIONARY) as CreditTier[]

    // 映射表覆盖的档位与字典完全一致(不多档、不少档)
    expect(Object.keys(CREDIT_TIER_TONE).sort()).toEqual([...tiers].sort())
    for (const tier of tiers) {
      expect(CREDIT_TIER_TONE[tier].label).toBe(CREDIT_TIER_DICTIONARY[tier].label)
    }

    // 本文件导出的文案集合恰好等于字典文案集合:没有任何字典之外的措辞
    const labelsFromTone = tiers.map((tier) => CREDIT_TIER_TONE[tier].label).sort()
    const labelsFromDictionary = tiers.map((tier) => CREDIT_TIER_DICTIONARY[tier].label).sort()
    expect(labelsFromTone).toEqual(labelsFromDictionary)

    // 阈值同样只有一处:本文件不携带阈值,字典下界与 shared 常量逐值相等
    expect(CREDIT_TIER_DICTIONARY.excellent.min).toBe(CREDIT_TIER_THRESHOLDS.excellentMin)
    expect(CREDIT_TIER_DICTIONARY.good.min).toBe(CREDIT_TIER_THRESHOLDS.goodMin)
  })

  it('creditToneColor 用生产 token 取到的 fg/bg 与 token.colorSuccess* 等逐项相等', () => {
    render(
      <ConfigProvider theme={antdTheme}>
        <TokenProbe />
      </ConfigProvider>,
    )

    const token = tokenBox.token
    if (!token) {
      throw new Error('未取到生产主题令牌')
    }

    expect(creditToneColor('success', token)).toEqual({
      fg: token.colorSuccess,
      bg: token.colorSuccessBg,
    })
    expect(creditToneColor('warning', token)).toEqual({
      fg: token.colorWarning,
      bg: token.colorWarningBg,
    })
    expect(creditToneColor('error', token)).toEqual({
      fg: token.colorError,
      bg: token.colorErrorBg,
    })

    // 中性降级取色不带任何分档语义色(spec「阈值未定档时不给出分档」的取色口径)
    expect(creditUntieredColor(token)).toEqual({ fg: token.colorText, bg: token.colorSplit })

    // 三档 fg 两两不同,避免不同档位取到同一令牌
    const fgs = (['success', 'warning', 'error'] as const).map(
      (tone) => creditToneColor(tone, token).fg,
    )
    expect(new Set(fgs).size).toBe(3)
  })
})