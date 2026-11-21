import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { STATUS_DICTIONARY, getStatusEntry } from '../../../shared/src/status'
import type { StatusDomain } from '../../../shared/src/status'
import { StatusBadge } from './StatusBadge'
import { designTokens } from '../tokens/tokens'

afterEach(cleanup)

/** 根节点即徽章本身(图标 + 文字都在它内部) */
const rootOf = (container: HTMLElement): HTMLElement => container.firstElementChild as HTMLElement

describe('StatusBadge(状态徽章)', () => {
  // design.md D8「状态徽章 · 正常态」:每个域每个枚举的文案与 data-tone 逐项相等
  it('七个域全部 37 条登记枚举:文案等于词表 label、data-tone 等于词表 tone', () => {
    const domains = Object.keys(STATUS_DICTIONARY) as StatusDomain[]
    expect(domains).toHaveLength(7)

    let checked = 0
    for (const domain of domains) {
      for (const status of Object.keys(STATUS_DICTIONARY[domain])) {
        const entry = getStatusEntry(domain, status)
        expect(entry).toBeDefined()
        if (!entry) continue

        const { container, unmount } = render(<StatusBadge domain={domain} status={status} />)
        const badge = rootOf(container)

        expect(badge.textContent).toBe(entry.label)
        expect(badge.dataset.tone).toBe(entry.tone)
        // 已登记枚举不带未登记标识
        expect(badge.dataset.unregistered).toBeUndefined()
        // 不得仅靠颜色传达状态:每个档位都同时给出图标与文字(03:74、UI设计规范:231)
        expect(badge.querySelector('svg')).not.toBeNull()

        checked += 1
        unmount()
      }
    }
    expect(checked).toBe(37)
  })

  // design.md D8「状态徽章 · 降级态」+ spec 场景「未登记枚举不静默」
  it('未登记枚举降级为原始枚举值 + 中性档位,不空白、不抛错、不自造文案', () => {
    const { container } = render(<StatusBadge domain="ticket" status="NOT_A_REAL_STATUS" />)
    const badge = rootOf(container)

    expect(badge.textContent).toBe('NOT_A_REAL_STATUS')
    expect(badge.textContent).not.toBe('')
    expect(badge.dataset.tone).toBe('neutral')
    expect(badge.dataset.unregistered).toBe('true')
    // 不许回退「未知」这类自造状态词(03:52)
    expect(badge.textContent).not.toContain('未知')
  })

  it('未登记枚举在不同域表现一致(domain 与 status 共同构成查表键)', () => {
    const { container } = render(<StatusBadge domain="settle" status="PENDING" size="sm" />)
    const badge = rootOf(container)

    // PENDING 只登记在 aicore 域:settle 域下应降级,而非串档到「待复核」
    expect(badge.dataset.tone).toBe('neutral')
    expect(badge.dataset.unregistered).toBe('true')
    expect(badge.textContent).toBe('PENDING')
    expect(screen.queryByText('待复核')).toBeNull()
  })

  // design.md D8「状态徽章 · 令牌」:令牌探针,证明组件源码无字面色值
  it('语义浅底取自主题令牌:更换 colorSuccessBg 后徽章背景同步变化', () => {
    const baseline = render(<StatusBadge domain="ticket" status="RESOLVED" />)
    const baselineBg = rootOf(baseline.container).style.background
    expect(baselineBg).not.toBe('')
    baseline.unmount()

    const overridden = render(
      <ConfigProvider theme={{ token: { colorSuccessBg: designTokens.color.infoBg } }}>
        <StatusBadge domain="ticket" status="RESOLVED" />
        <span data-testid="token-probe" style={{ background: designTokens.color.infoBg }} />
      </ConfigProvider>,
    )

    const badge = overridden.container.querySelector('[data-tone]') as HTMLElement
    const probe = screen.getByTestId('token-probe') as HTMLElement
    expect(probe.style.background).not.toBe('')
    expect(badge.style.background).toBe(probe.style.background)
    expect(badge.style.background).not.toBe(baselineBg)
  })

  // tasks 3.4:图标 aria-hidden、文字为可访问名称,data-tone 不参与可访问名称
  it('图标对读屏隐藏,可访问名称只有文字', () => {
    const { container } = render(<StatusBadge domain="ticket" status="PROCESSING" />)
    const badge = rootOf(container)
    const icon = badge.querySelector('svg')

    expect(icon).not.toBeNull()
    expect(icon?.getAttribute('aria-hidden')).toBe('true')
    expect(icon?.querySelector('title')).toBeNull()
    // 图标不构成 img 角色,读屏拿不到额外名称
    expect(screen.queryByRole('img')).toBeNull()
    // 可访问名称 = 词表文案本身,不含档位/尺寸等装饰信息
    expect(screen.getByText('处理中').textContent).toBe('处理中')
    expect(badge.getAttribute('aria-label')).toBeNull()
    expect(badge.textContent).not.toContain('primary')
  })

  it('size 区分尺寸,缺省 md;两档都保留图标与文字', () => {
    const smRender = render(<StatusBadge domain="ticket" status="PROCESSING" size="sm" />)
    const sm = rootOf(smRender.container)
    const mdRender = render(<StatusBadge domain="ticket" status="PROCESSING" />)
    const md = rootOf(mdRender.container)

    expect(sm.dataset.size).toBe('sm')
    expect(md.dataset.size).toBe('md')
    expect(Number.parseFloat(sm.style.fontSize)).toBeLessThan(Number.parseFloat(md.style.fontSize))
    expect(sm.textContent).toBe('处理中')
    expect(md.textContent).toBe('处理中')
  })
})
