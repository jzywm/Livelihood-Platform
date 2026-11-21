import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { CREDIT_TIER_DICTIONARY, CREDIT_TIER_THRESHOLDS, getCreditTier } from '@minsheng/shared'
import type { cred } from '@minsheng/api-client/src/generated'
import { ShopHeader } from './ShopHeader'

/**
 * 一店一档 · 主体头(tasks 2.1 · spec Requirement「档案六分区一屏聚合」的
 * Scenario「脱敏数据原样展示」+「价目表与禁入承诺按契约展示」的 Scenario「承诺未标注」,
 * design.md D2 / D4):
 * - 名称 / 品类原样呈现,含脱敏字符 `*` 不被还原;
 * - 承诺标识只在 `status === 'COMMITTED'` 时出现,`REVOKED` 与缺失都不出现,且不留空位;
 * - 禁购标识只在 `restricted === true` 时出现,`false` 与缺失都不出现;
 * - 信用分档位随共享阈值跨档变化:用例只断言 `data-tier` 与档位文案(均取自
 *   `@minsheng/shared` 的字典 / 判定函数),不断言色值字面量,也不在用例里写 85 / 60;
 * - `archive` 缺失时组件返回 null(裁决 R2)。
 */

type MerchantArchive = cred.components['schemas']['MerchantArchive']
type CommitmentResult = cred.components['schemas']['CommitmentResult']
type AgeGateResult = cred.components['schemas']['AgeGateResult']

/** 契约同形档案:名称故意保留服务端脱敏占位符 `*`(契约示例「张*饭馆」) */
const archiveOf = (patch: Partial<MerchantArchive> = {}): MerchantArchive => ({
  merchantId: 'm_20260825001',
  name: '张*饭馆',
  category: '餐饮',
  creditScore: 92,
  ...patch,
})

/** 契约同形承诺结果:状态只有 COMMITTED / REVOKED */
const commitmentOf = (status: CommitmentResult['status']): CommitmentResult => ({
  status,
  updatedAt: '2026-11-20T09:10:00Z',
})

/** 契约同形禁购结果 */
const ageGateOf = (restricted: boolean): AgeGateResult => ({
  restricted,
  updatedAt: '2026-11-20T09:10:00Z',
})

/** 信用分根节点:档位随分值跨档,断言用 `data-tier` 而非颜色 */
const creditOf = (): HTMLElement => screen.getByTestId('shop-header-credit')

afterEach(cleanup)

describe('主体头 · 名称与品类(任务 2.1 / spec Scenario「脱敏数据原样展示」)', () => {
  it('名称与品类原样呈现,脱敏字符 * 不被还原、不被二次脱敏', () => {
    render(<ShopHeader archive={archiveOf()} />)

    expect(screen.getByTestId('shop-header')).toBeTruthy()
    // 名称逐字等于服务端返回值:`*` 保留,不补全为完整名称
    expect(screen.getByTestId('shop-header-name').textContent).toBe('张*饭馆')
    expect(screen.getByTestId('shop-header-category').textContent).toBe('餐饮')
    // 脱敏占位符仍在,且没有被替换成别的脱敏形式
    expect(screen.getByTestId('shop-header').textContent).toContain('*')
  })

  it('名称作为区块标题呈现(h2),不与页面容器的唯一 h1 冲突(design.md D1)', () => {
    render(<ShopHeader archive={archiveOf()} />)

    const heading = screen.getByRole('heading', { level: 2, name: '张*饭馆' })
    expect(heading).toBeTruthy()
    // 主体头自身不渲染 h1:页面级标题只由 PageContainer 承载
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
  })

  it('archive 缺失时返回 null,不渲染占位主体头(裁决 R2)', () => {
    render(<ShopHeader />)

    expect(screen.queryByTestId('shop-header')).toBeNull()
    expect(screen.queryByTestId('shop-header-name')).toBeNull()
  })
})

describe('主体头 · 承诺标识(design.md D4 / spec Scenario「承诺未标注」)', () => {
  it('COMMITTED 显示「未成年人禁入承诺」标识', () => {
    render(<ShopHeader archive={archiveOf()} commitment={commitmentOf('COMMITTED')} />)

    const badge = screen.getByTestId('shop-header-commitment')
    expect(badge.textContent).toBe('未成年人禁入承诺')
  })

  it('REVOKED 不显示承诺标识,也不显示「未承诺」之类占位', () => {
    render(<ShopHeader archive={archiveOf()} commitment={commitmentOf('REVOKED')} />)

    expect(screen.queryByTestId('shop-header-commitment')).toBeNull()
    expect(screen.queryByText('未成年人禁入承诺')).toBeNull()
    // 不留空位:标识行整段不渲染
    expect(screen.queryByTestId('shop-header-badges')).toBeNull()
    expect(screen.getByTestId('shop-header').textContent).not.toContain('承诺')
  })

  it('承诺缺失(不适用)同样不显示承诺标识', () => {
    render(<ShopHeader archive={archiveOf()} />)

    expect(screen.queryByTestId('shop-header-commitment')).toBeNull()
    expect(screen.queryByText('未成年人禁入承诺')).toBeNull()
  })
})

describe('主体头 · 禁购标识(design.md D4)', () => {
  it('restricted 为 true 显示「禁未成年」标识', () => {
    render(<ShopHeader archive={archiveOf()} ageGate={ageGateOf(true)} />)

    expect(screen.getByTestId('shop-header-age-gate').textContent).toBe('禁未成年')
  })

  it('restricted 为 false 不显示禁购标识', () => {
    render(<ShopHeader archive={archiveOf()} ageGate={ageGateOf(false)} />)

    expect(screen.queryByTestId('shop-header-age-gate')).toBeNull()
    expect(screen.queryByText('禁未成年')).toBeNull()
    expect(screen.queryByTestId('shop-header-badges')).toBeNull()
  })

  it('禁购缺失同样不显示标识', () => {
    render(<ShopHeader archive={archiveOf()} />)

    expect(screen.queryByTestId('shop-header-age-gate')).toBeNull()
    expect(screen.queryByText('禁未成年')).toBeNull()
  })

  it('承诺与禁购同时成立时两个标识并存,互不覆盖', () => {
    render(
      <ShopHeader
        archive={archiveOf()}
        commitment={commitmentOf('COMMITTED')}
        ageGate={ageGateOf(true)}
      />,
    )

    expect(screen.getByTestId('shop-header-commitment').textContent).toBe('未成年人禁入承诺')
    expect(screen.getByTestId('shop-header-age-gate').textContent).toBe('禁未成年')
  })
})

describe('主体头 · 信用分(档位来自共享阈值)', () => {
  it('分值跨档时 data-tier 与档位文案同步变化(阈值全部取自 @minsheng/shared)', () => {
    const { excellentMin } = CREDIT_TIER_THRESHOLDS
    const { rerender } = render(
      <ShopHeader archive={archiveOf({ creditScore: excellentMin - 1 })} />,
    )

    // 关注档:档位键来自共享判定函数,文案来自共享字典
    expect(creditOf().getAttribute('data-tier')).toBe(getCreditTier(excellentMin - 1))
    expect(creditOf().getAttribute('data-tier')).toBe('good')
    expect(creditOf().textContent).toContain(CREDIT_TIER_DICTIONARY.good.label)
    expect(creditOf().textContent).toContain(String(excellentMin - 1))

    // 跨到放心档:同一分值输入触发另一档,文案随档位切换
    rerender(<ShopHeader archive={archiveOf({ creditScore: excellentMin })} />)

    expect(creditOf().getAttribute('data-tier')).toBe(getCreditTier(excellentMin))
    expect(creditOf().getAttribute('data-tier')).toBe('excellent')
    expect(creditOf().textContent).toContain(CREDIT_TIER_DICTIONARY.excellent.label)
    expect(creditOf().textContent).not.toContain(CREDIT_TIER_DICTIONARY.good.label)
    expect(creditOf().textContent).toContain(String(excellentMin))
  })

  it('主体头只传分值,不把档位当入参;低分同样落在共享判定的风险档', () => {
    const { goodMin } = CREDIT_TIER_THRESHOLDS
    render(<ShopHeader archive={archiveOf({ creditScore: goodMin - 1 })} />)

    expect(creditOf().getAttribute('data-tier')).toBe(getCreditTier(goodMin - 1))
    expect(creditOf().getAttribute('data-tier')).toBe('risk')
    expect(creditOf().textContent).toContain(CREDIT_TIER_DICTIONARY.risk.label)
  })
})