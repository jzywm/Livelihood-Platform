import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import * as icons from './index'

/**
 * 图标层用例(spec「图标只有一处来源」、design.md D4)。
 *
 * 断言口径:具名图标逐个渲染、对读屏隐藏、几何与填色取自 1em / currentColor
 * (apps/docs/02-设计令牌.md §5「统一由 packages/ui 维护图标集」),且导出面恰为 8 个具名图标。
 */

afterEach(cleanup)

/** 与状态档位 / 核验档位一一对应的 8 个具名图标 */
const ICON_NAMES = [
  'StatusSuccessIcon',
  'StatusPrimaryIcon',
  'StatusWarningIcon',
  'StatusErrorIcon',
  'StatusNeutralIcon',
  'VerifyPendingIcon',
  'VerifyCompliantIcon',
  'VerifyAbnormalIcon',
] as const

/** 渲染单个具名图标并取回根 svg */
function renderIcon(name: (typeof ICON_NAMES)[number]) {
  const Icon = icons[name]
  const { container, unmount } = render(<Icon />)
  return { svg: container.querySelector('svg'), unmount }
}

describe('icons(业务语义具名图标层)', () => {
  it('八个具名图标逐项渲染成功,根 svg 对读屏隐藏且图形只由 path / circle / rect 组成', () => {
    for (const name of ICON_NAMES) {
      const { svg, unmount } = renderIcon(name)

      expect(svg, name).not.toBeNull()
      // 图形不构成可访问名称:语义由消费方相邻文字承担(02 §5、03:74)
      expect(svg?.getAttribute('aria-hidden'), name).toBe('true')
      expect(svg?.getAttribute('focusable'), name).toBe('false')
      // 无 title / role=img,读屏拿不到额外名称
      expect(svg?.querySelector('title'), name).toBeNull()
      expect(svg?.getAttribute('role'), name).toBeNull()

      // 图形原语只允许 path / circle / rect
      const shapes = Array.from(svg?.children ?? []).map((child) => child.tagName.toLowerCase())
      expect(shapes.length, name).toBeGreaterThan(0)
      for (const shape of shapes) {
        expect(['path', 'circle', 'rect'], name).toContain(shape)
      }

      unmount()
    }
  })

  it('宽高随字号取 1em、填色为 currentColor,且图形内不含任何色值字面量', () => {
    for (const name of ICON_NAMES) {
      const { svg, unmount } = renderIcon(name)

      expect(svg?.getAttribute('width'), name).toBe('1em')
      expect(svg?.getAttribute('height'), name).toBe('1em')
      expect(svg?.getAttribute('fill'), name).toBe('currentColor')
      // 16 格网格与既有图形坐标一致(形状原样搬入,视觉不变)
      expect(svg?.getAttribute('viewBox'), name).toBe('0 0 16 16')

      // 色值只能来自 currentColor / none:出现字面色值即风格漂移的来源
      for (const node of [svg, ...Array.from(svg?.children ?? [])]) {
        for (const attr of Array.from(node?.attributes ?? [])) {
          expect(attr.value, `${name} ${attr.name}`).not.toMatch(/#[0-9a-f]{3,8}|rgba?\(|hsla?\(/i)
        }
      }

      unmount()
    }
  })

  it('导出面恰为 8 个具名图标,且每个都可用(新增档位只在此处加一处定义)', () => {
    const exported = Object.keys(icons)
    expect(exported).toHaveLength(8)
    expect(exported.sort()).toEqual([...ICON_NAMES].sort())

    for (const name of ICON_NAMES) {
      expect(icons[name], name).toBeDefined()
      expect(typeof icons[name], name).toBe('function')
    }
  })
})