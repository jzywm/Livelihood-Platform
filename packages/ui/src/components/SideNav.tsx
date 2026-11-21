import { theme } from 'antd'
import type { CSSProperties } from 'react'
import { designTokens } from '../tokens/tokens'

/**
 * 侧边导航(spec「顶栏与侧栏只由外壳渲染一次」,tasks 1.5)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——自绘展示件;分组/菜单项全部由调用方传入数据,本组件不读路由、不读角色常量
 *   (spec「装配与展示分离」:组件只接受数据与回调);
 * - 收窄:选中项语义固定为「语义主色浅底 + 左侧 3px 主色条」(`apps/docs/UI设计规范.md:179`);
 *   折叠态只隐藏菜单项文字(视觉隐藏,可访问名称保留),分组标题不丢失;
 * - 断言:选中项带 `data-selected` 与可访问名称、折叠态分组标题仍在、`role=navigation` 存在
 *   (SideNav.test.tsx)。
 *
 * 结构尺寸:展开 200px / 折叠 64px、选中条 3px —— 令牌层无对应档,常量登记
 * (3px 出处 UI设计规范.md:179);颜色/字号/圆角/间距仍全取令牌。
 */

/** 侧栏结构尺寸(UI设计规范.md:179;令牌层无宽度/条宽档,常量登记) */
const EXPANDED_WIDTH = 200
const COLLAPSED_WIDTH = 64
const SELECTED_BAR_WIDTH = 3

/** 折叠态隐藏文字但保留可访问名称(与 Skeleton.tsx 的视觉隐藏同一口径) */
const VISUALLY_HIDDEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
}

export interface SideNavItem {
  /** 稳定键:选中判定与回调都传它 */
  key: string
  /** 菜单项名称(白话文案由装配层给) */
  label: string
}

export interface SideNavGroup {
  /** 分组稳定键 */
  key: string
  /** 分组标题(白话分组,折叠态下不丢失) */
  label: string
  items: readonly SideNavItem[]
}

export interface SideNavProps {
  /** 分组菜单(按角色动态显隐由装配层算好再传入) */
  groups: readonly SideNavGroup[]
  /** 当前选中项 key */
  selectedKey?: string
  /** 折叠态:隐藏菜单项文字,分组标题保留 */
  collapsed?: boolean
  /** 点击菜单项的回调(外壳装配层负责导航) */
  onSelect?: (key: string) => void
  /** 可访问名称,缺省「侧边导航」;也是断言定位点 */
  ariaLabel?: string
  /** 断言定位标识 */
  testId?: string
}

export function SideNav({
  groups,
  selectedKey,
  collapsed = false,
  onSelect,
  ariaLabel = '侧边导航',
  testId = 'side-nav',
}: SideNavProps) {
  const { token } = theme.useToken()

  return (
    <nav
      aria-label={ariaLabel}
      data-testid={testId}
      data-collapsed={collapsed ? 'true' : undefined}
      style={{
        width: collapsed ? COLLAPSED_WIDTH : EXPANDED_WIDTH,
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: designTokens.space['5'],
        padding: `${designTokens.space['3']} ${designTokens.space['2']}`,
        background: token.colorBgContainer,
        borderRight: `1px solid ${token.colorBorder}`,
      }}
    >
      {groups.map((group) => (
        <div key={group.key} data-group-key={group.key}>
          <div
            style={{
              padding: `0 ${designTokens.space['2']} ${designTokens.space['1']}`,
              fontSize: token.fontSizeSM,
              color: token.colorTextTertiary,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
            }}
          >
            {group.label}
          </div>
          <ul
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: designTokens.space['1'],
            }}
          >
            {group.items.map((item) => {
              const selected = item.key === selectedKey
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => onSelect?.(item.key)}
                    data-item-key={item.key}
                    data-selected={selected ? 'true' : undefined}
                    aria-current={selected ? 'page' : undefined}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      width: '100%',
                      padding: `${designTokens.space['2']} ${designTokens.space['2']}`,
                      borderLeft: `${SELECTED_BAR_WIDTH}px solid ${
                        selected ? token.colorPrimary : 'transparent'
                      }`,
                      borderRadius: token.borderRadiusSM,
                      background: selected ? token.colorPrimaryBg : 'transparent',
                      color: selected ? token.colorPrimary : token.colorTextSecondary,
                      fontSize: token.fontSize,
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={collapsed ? VISUALLY_HIDDEN : undefined}>{item.label}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

export default SideNav
