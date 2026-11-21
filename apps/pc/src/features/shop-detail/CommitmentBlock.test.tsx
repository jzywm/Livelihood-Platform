import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { cred } from '@minsheng/api-client/src/generated'
import { CommitmentBlock } from './CommitmentBlock'

/**
 * 承诺与禁购明细(tasks 2.4 · spec Requirement「价目表与禁入承诺按契约展示」,
 * design.md D4 / D7):
 * - `COMMITTED` 显示承诺明细;`REVOKED` 不显示任何承诺文字,也不出现「未承诺」灰态;
 * - `restricted === true` 显示禁购明细;`restricted === false` 或整体缺失时渲染为空;
 * - 只展示,不出现标注 / 撤销 / 编辑入口(spec Scenario「不造假入口」);
 * - 审计信息只到「最后更新时间」,不显示操作人 / 原因 / 历史。
 */

type CommitmentResult = cred.components['schemas']['CommitmentResult']
type AgeGateResult = cred.components['schemas']['AgeGateResult']

/** 契约示例时间 `2026-01-15T10:30:00Z`:展示口径固定东八区,即 18:30:00 */
const UPDATED_AT_TEXT = '2026-01-15 18:30:00'

const committed = (updatedAt = '2026-01-15T10:30:00Z'): CommitmentResult => ({
  status: 'COMMITTED',
  updatedAt,
})

const revoked = (): CommitmentResult => ({
  status: 'REVOKED',
  updatedAt: '2026-01-15T10:30:00Z',
})

const ageGate = (restricted = true, updatedAt = '2026-01-15T10:30:00Z'): AgeGateResult => ({
  restricted,
  updatedAt,
})

afterEach(() => {
  cleanup()
})

describe('承诺与禁购明细 · CRED-04 commitment / ageGate(任务 2.4)', () => {
  it('COMMITTED 显示承诺明细与最后更新时间', () => {
    const { container } = render(<CommitmentBlock commitment={committed()} />)

    expect(container.firstChild).not.toBeNull()
    expect(screen.getByTestId('shop-detail-commitment').textContent).toBe(
      `已标注未成年人禁入承诺，最后更新：${UPDATED_AT_TEXT}`,
    )
    // 未触发禁购条件:禁购明细不渲染
    expect(screen.queryByTestId('shop-detail-age-gate')).toBeNull()
  })

  it('REVOKED 不显示任何承诺文字,也不出现「未承诺」(spec Scenario「承诺未标注」)', () => {
    const { container } = render(<CommitmentBlock commitment={revoked()} />)

    // 组件整体返回 null,不占位、不留灰态
    expect(container.firstChild).toBeNull()
    expect(screen.queryByTestId('shop-detail-commitment-block')).toBeNull()
    expect(screen.queryByText(/承诺/u)).toBeNull()
    expect(screen.queryByText('未承诺')).toBeNull()
  })

  it('restricted=true 显示禁购明细与最后更新时间', () => {
    render(<CommitmentBlock ageGate={ageGate(true)} />)

    expect(screen.getByTestId('shop-detail-age-gate').textContent).toBe(
      `该商户已被标记为禁未成年，最后更新：${UPDATED_AT_TEXT}`,
    )
    // 承诺未标注:不因禁购成立而补出承诺文字
    expect(screen.queryByTestId('shop-detail-commitment')).toBeNull()
  })

  it('restricted=false 时渲染为空', () => {
    const { container } = render(<CommitmentBlock ageGate={ageGate(false)} />)

    expect(container.firstChild).toBeNull()
    expect(screen.queryByText(/禁未成年/u)).toBeNull()
  })

  it('commitment 与 ageGate 都缺失时渲染为空(container.firstChild 为 null)', () => {
    const { container } = render(<CommitmentBlock />)

    expect(container.firstChild).toBeNull()
  })

  it('REVOKED 不影响禁购明细的独立展示:只显示禁购一段', () => {
    render(<CommitmentBlock commitment={revoked()} ageGate={ageGate(true)} />)

    expect(screen.queryByTestId('shop-detail-commitment')).toBeNull()
    expect(screen.getByTestId('shop-detail-age-gate').textContent).toBe(
      `该商户已被标记为禁未成年，最后更新：${UPDATED_AT_TEXT}`,
    )
    expect(screen.getByTestId('shop-detail-commitment-block').textContent).toBe(
      `该商户已被标记为禁未成年，最后更新：${UPDATED_AT_TEXT}`,
    )
  })

  it('两者同时成立时并列展示承诺与禁购明细', () => {
    render(<CommitmentBlock commitment={committed()} ageGate={ageGate(true)} />)

    expect(screen.getByTestId('shop-detail-commitment')).toBeTruthy()
    expect(screen.getByTestId('shop-detail-age-gate')).toBeTruthy()
    expect(screen.getByTestId('shop-detail-commitment-block').textContent).toBe(
      `已标注未成年人禁入承诺，最后更新：${UPDATED_AT_TEXT}` +
        `该商户已被标记为禁未成年，最后更新：${UPDATED_AT_TEXT}`,
    )
  })

  it('updatedAt 缺失时只省略「最后更新」从句,不补占位时间', () => {
    render(<CommitmentBlock commitment={committed('')} ageGate={ageGate(true, '')} />)

    expect(screen.getByTestId('shop-detail-commitment').textContent).toBe('已标注未成年人禁入承诺')
    expect(screen.getByTestId('shop-detail-age-gate').textContent).toBe('该商户已被标记为禁未成年')
    expect(screen.getByTestId('shop-detail-commitment-block').textContent).not.toContain('最后更新')
  })

  it('updatedAt 为 undefined(字段缺失)时省略「最后更新」从句', () => {
    const missingCommitment = {
      status: 'COMMITTED',
      updatedAt: undefined,
    } as unknown as CommitmentResult
    const missingAgeGate = { restricted: true, updatedAt: undefined } as unknown as AgeGateResult
    render(<CommitmentBlock commitment={missingCommitment} ageGate={missingAgeGate} />)

    expect(screen.getByTestId('shop-detail-commitment').textContent).toBe('已标注未成年人禁入承诺')
    expect(screen.getByTestId('shop-detail-age-gate').textContent).toBe('该商户已被标记为禁未成年')
    expect(screen.getByTestId('shop-detail-commitment-block').textContent).not.toContain('最后更新')
  })

  it('updatedAt 无法解析为时间时不渲染「最后更新」从句,也不显示日期占位符 —', () => {
    // 与 PriceListSection.tsx 同口径:无效时间不显示 shared 的 DATE_PLACEHOLDER
    render(
      <CommitmentBlock
        commitment={committed('not-a-date')}
        ageGate={ageGate(true, 'not-a-date')}
      />,
    )

    const block = screen.getByTestId('shop-detail-commitment-block')
    expect(screen.getByTestId('shop-detail-commitment').textContent).toBe('已标注未成年人禁入承诺')
    expect(screen.getByTestId('shop-detail-age-gate').textContent).toBe('该商户已被标记为禁未成年')
    expect(block.textContent).not.toContain('最后更新')
    expect(block.textContent).not.toContain('—')
  })

  it('只读展示:不出现按钮 / 链接 / 标注撤销编辑入口(spec Scenario「不造假入口」)', () => {
    const { container } = render(
      <CommitmentBlock commitment={committed()} ageGate={ageGate(true)} />,
    )

    expect(container.querySelector('button, a, input, [role="button"], [role="link"]')).toBeNull()
    expect(screen.queryByText('撤销')).toBeNull()
    expect(screen.queryByText('编辑')).toBeNull()
    // 审计信息只到更新时间:不出现操作人 / 原因 / 历史
    expect(screen.queryByText(/操作人|操作原因|变更历史/u)).toBeNull()
  })
})
