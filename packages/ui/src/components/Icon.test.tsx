import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import type { ReactElement } from 'react'
import * as iconModule from './Icon'
import { Icon } from './Icon'
import type { IconName, IconTone } from './Icon'
import { antdTheme, designTokens } from '../tokens/tokens'

/**
 * Icon 基础图标的收窄面断言(tasks 2.1 / spec「图标经统一组件取用」)。
 *
 * 口径与 ./README.md 一致:数据属性锚定结构、可访问名称用 role 断言、
 * 收窄面逐条对应一个用例。期望色值一律来自 tokens.ts,用例内不写字面色值;
 * 渲染一律套 UiThemeProvider 同款主题(antdTheme),保证取色就是生产取色。
 */

afterEach(cleanup)

/**
 * 八个母题的类型层枚举:漏写一个即编译失败(Record<IconName, true> 要求穷尽),
 * 同时给运行期提供遍历清单。
 */
const ALL_ICON_NAMES: Record<IconName, true> = {
  check: true,
  chain: true,
  scan: true,
  shield: true,
  credit: true,
  trace: true,
  search: true,
  arrow: true,
}

/** 运行期清单(键顺序无关) */
const ICON_NAMES = Object.keys(ALL_ICON_NAMES) as IconName[]

/**
 * 语义色档 → 期望令牌值(取自 tokens.ts 的语义色,不是字面色值)。
 * `danger` 对应令牌键 `colorError`;`default` 对应「次要文字」灰 `colorTextSecondary`。
 */
const TONE_TOKENS: Record<IconTone, string> = {
  success: designTokens.color.success,
  warning: designTokens.color.warning,
  danger: designTokens.color.error,
  info: designTokens.color.info,
  default: designTokens.color.textSecondary,
}

/**
 * `#RRGGBB` → 计算样式里的 `rgb(r, g, b)`。
 *
 * 取色只能比计算样式:CSSOM 一律把色值规范化成 rgb 再回读(jsdom 同口径),
 * 拿 hex 字面量去比 style 序列化值必然对不上,故期望值也按同一形式换算。
 */
function toRgb(hex: string): string {
  const value = hex.replace('#', '')
  const r = Number.parseInt(value.slice(0, 2), 16)
  const g = Number.parseInt(value.slice(2, 4), 16)
  const b = Number.parseInt(value.slice(4, 6), 16)
  return `rgb(${r}, ${g}, ${b})`
}

/** 五档语义色的期望计算色:由 tokens.ts 的令牌值换算而来,用例内不出现字面色值 */
const EXPECTED_TONE_RGB: Record<IconTone, string> = {
  success: toRgb(TONE_TOKENS.success),
  warning: toRgb(TONE_TOKENS.warning),
  danger: toRgb(TONE_TOKENS.danger),
  info: toRgb(TONE_TOKENS.info),
  default: toRgb(TONE_TOKENS.default),
}

/** 生产同款主题容器:颜色令牌由 antdTheme 注入,与 UiThemeProvider 一致 */
const withTheme = (ui: ReactElement) => render(<ConfigProvider theme={antdTheme}>{ui}</ConfigProvider>)

/** 取根 svg(每个图标一个 svg 根) */
function svgOf(container: HTMLElement): SVGSVGElement {
  const svg = container.querySelector('svg')
  expect(svg).not.toBeNull()
  return svg as SVGSVGElement
}

describe('Icon(基础图标,tasks 2.1)', () => {
  // spec 场景「页面不内联图标路径」的第一半:8 枚母题各渲染一次不抛错,几何只在本组件内
  it('八个母题全部渲染成功:24×24 网格,图形只由内联 path 组成', () => {
    expect(ICON_NAMES).toHaveLength(8)

    for (const name of ICON_NAMES) {
      const { container, unmount } = withTheme(<Icon name={name} size="20" aria-hidden />)
      const svg = svgOf(container)

      // 网格口径:UI设计规范.md §5 的 24×24 基础网格
      expect(svg.getAttribute('viewBox'), name).toBe('0 0 24 24')
      expect(svg.getAttribute('data-icon'), name).toBe(name)

      // 图形只由内联 path 组成:没有第二个图形来源(不引第三方图标包,design.md D6)
      const paths = Array.from(svg.querySelectorAll('path'))
      expect(paths.length, name).toBeGreaterThan(0)
      expect(paths.length, name).toBe(svg.children.length)
      for (const path of paths) {
        const d = path.getAttribute('d')
        expect(d, name).toBeTruthy()
        // 路径必须以绘制命令开头,便于静态核对「几何确实写在 d 里」
        expect(d, name).toMatch(/^[Mm]/)
      }

      // 图形内无任何色值字面量:颜色只经 currentColor 随语义色令牌变化。
      // `style` 属性不在此列 —— React 经 CSSOM 写入、序列化时已把色值规范成 rgb(...),
      // 扫它的字符串是恒假断言;颜色改由「五种 tone」用例按计算样式逐档比对令牌(更强)。
      for (const node of [svg, ...paths]) {
        for (const attr of Array.from((node as Element).attributes)) {
          if (attr.name === 'style') continue
          expect(attr.value, `${name} ${attr.name}`).not.toMatch(/#[0-9a-f]{3,8}|rgba?\(|hsla?\(/i)
        }
      }
      expect(svg.getAttribute('stroke'), name).toBe('currentColor')

      unmount()
    }
  })

  // 收窄面:size 两档(20 导航 / 16 行内)
  it('20 / 16 两档尺寸逐档生效,且都落在 24×24 网格上', () => {
    for (const size of ['20', '16'] as const) {
      const { container, unmount } = withTheme(<Icon name="chain" size={size} aria-hidden />)
      const svg = svgOf(container)

      expect(svg.getAttribute('width'), size).toBe(size)
      expect(svg.getAttribute('height'), size).toBe(size)
      expect(svg.getAttribute('viewBox'), size).toBe('0 0 24 24')

      unmount()
    }

    // 两档确实不同尺寸(不是把 16 也渲染成 20)
    const big = withTheme(<Icon name="chain" size="20" aria-hidden />)
    const bigWidth = Number.parseFloat(svgOf(big.container).getAttribute('width') ?? '')
    big.unmount()
    const small = withTheme(<Icon name="chain" size="16" aria-hidden />)
    const smallWidth = Number.parseFloat(svgOf(small.container).getAttribute('width') ?? '')
    small.unmount()

    expect(bigWidth).toBeGreaterThan(smallWidth)
    expect(smallWidth).toBe(16)
  })

  // spec 场景「语义色随状态变化」:成功 / 警告 / 危险三档(及信息 / 默认)各取对应令牌。
  // 强断言落在计算样式上:写死任何色值(不是该档令牌)都会在这里失败。
  it('五种 tone 分别取对应语义色令牌,不出现硬编码色值', () => {
    const renderedColors = new Set<string>()

    for (const tone of Object.keys(TONE_TOKENS) as IconTone[]) {
      const { container, unmount } = withTheme(<Icon name="shield" size="20" tone={tone} aria-hidden />)
      const svg = svgOf(container)

      // tone 以 data-tone 暴露,便于页面与用例锚定档位
      expect(svg.getAttribute('data-tone'), tone).toBe(tone)
      // 计算色逐档等于 tokens.ts 令牌值的 rgb 换算
      const computedColor = getComputedStyle(svg).color
      expect(computedColor, tone).toBe(EXPECTED_TONE_RGB[tone])

      renderedColors.add(computedColor)
      unmount()
    }

    // 五档必须互不相同:否则「随状态变色」名存实亡
    expect(renderedColors.size).toBe(5)
  })

  it('tone 缺省为 default(默认灰):取「次要文字」令牌而不是「辅助 / 占位」色', () => {
    const { container, unmount } = withTheme(<Icon name="search" size="16" aria-hidden />)
    const svg = svgOf(container)
    const computed = getComputedStyle(svg).color

    // 缺省档即 tone="default"
    expect(svg.getAttribute('data-tone')).toBe('default')
    expect(computed).toBe(EXPECTED_TONE_RGB.default)
    // 取的是「次要文字」灰 #4B5563;不是「辅助 / 占位」的 colorTextTertiary(16px 图形在白底上发灰)
    expect(computed).toBe(toRgb(designTokens.color.textSecondary))
    expect(computed).not.toBe(toRgb(designTokens.color.textTertiary))

    unmount()
  })

  // 收窄面:无 aria-label 时必须显式 aria-hidden(装饰性图标)
  it('无 aria-label 时须 aria-hidden:对读屏隐藏、无 role、无 title', () => {
    const { container, unmount } = withTheme(<Icon name="check" size="16" aria-hidden />)
    const svg = svgOf(container)

    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('aria-label')).toBeNull()
    expect(svg.getAttribute('role')).toBeNull()
    expect(svg.getAttribute('focusable')).toBe('false')
    expect(svg.querySelector('title')).toBeNull()
    // 不构成 img 角色,读屏拿不到额外名称
    expect(container.querySelector('[role="img"]')).toBeNull()

    unmount()
  })

  // 收窄面:给 aria-label 时以 role="img" 参与可访问树,不再 aria-hidden
  it('给 aria-label 时以 role="img" 暴露可访问名称,不再 aria-hidden', () => {
    const { container, unmount } = withTheme(<Icon name="check" size="20" aria-label="核验通过" />)
    const svg = svgOf(container)

    expect(svg.getAttribute('aria-label')).toBe('核验通过')
    expect(svg.getAttribute('role')).toBe('img')
    expect(svg.getAttribute('aria-hidden')).toBeNull()
    // 名称只来自 aria-label,图形本身不再带 title
    expect(svg.querySelector('title')).toBeNull()

    unmount()
  })

  /**
   * 收窄面补充:空串不构成可访问名称 —— 不许出现「没有可访问名、又没有 aria-hidden」的渲染结果。
   * 传空串时按装饰性图标处理(aria-hidden、无 role="img"),并触发开发期断言提示调用点。
   */
  it('aria-label="" 时按装饰性图标处理:不出现无名 role="img",并触发开发期断言', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    try {
      const { container, unmount } = withTheme(<Icon name="check" size="20" aria-label="" />)
      const svg = svgOf(container)

      // role="img" ⟺ 有非空可访问名:空串走 aria-hidden 分支
      expect(svg.getAttribute('aria-label')).toBeNull()
      expect(svg.getAttribute('role')).toBeNull()
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      expect(svg.getAttribute('focusable')).toBe('false')
      expect(container.querySelector('[role="img"]')).toBeNull()

      // 开发期提示调用点「传了空 aria-label」,而不是静默降级
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('aria-label'))

      unmount()
    } finally {
      errorSpy.mockRestore()
    }
  })

  /** 纯空白与空串同口径:trim 后为空即无可访问名 */
  it('aria-label="  "(纯空白)时同样不出无名 role="img",并触发开发期断言', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    try {
      const { container, unmount } = withTheme(<Icon name="shield" size="16" aria-label="  " />)
      const svg = svgOf(container)

      expect(svg.getAttribute('aria-label')).toBeNull()
      expect(svg.getAttribute('role')).toBeNull()
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      expect(container.querySelector('[role="img"]')).toBeNull()

      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('aria-label'))

      unmount()
    } finally {
      errorSpy.mockRestore()
    }
  })

  /**
   * 收窄面:可访问性二选一 —— 既不给 aria-label 也不声明 aria-hidden 时,类型层不可赋值。
   * 本用例由 `pnpm --filter @minsheng/ui exec tsc -p tsconfig.json --noEmit` 兜住;
   * 若约束被放宽(该行不再报错),`@ts-expect-error` 会以「未使用的指令」反过来报错。
   */
  it('可访问性二选一:两者都不给时类型层拒绝编译', () => {
    // @ts-expect-error 装饰性图标须显式 aria-hidden、信息性图标须给 aria-label,没有第三种写法
    const invalid = <Icon name="check" size="20" />
    // 仅验证类型层,不渲染(运行期本组件不会走到这条分支)
    expect(invalid).toBeTruthy()
  })

  // spec 场景「页面不内联图标路径」的第二半:模块只出口组件,不出口任何图形/路径数据
  it('模块只出口 Icon 组件:图形与路径数据不外泄,页面无法绕开统一组件', () => {
    expect(Object.keys(iconModule)).toEqual(['Icon'])
    expect(Object.keys(iconModule)).not.toContain('GLYPHS')
    expect(Object.keys(iconModule)).not.toContain('paths')
  })
})