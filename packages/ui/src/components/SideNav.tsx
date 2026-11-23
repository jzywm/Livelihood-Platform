import { Menu, theme } from 'antd'
import type { MenuProps } from 'antd'
import type { CSSProperties } from 'react'

/**
 * 侧边导航(spec「后台布局承载导航且地标不退化」,tasks 2.2)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——菜单数据仍全部由调用方传入,本组件不读路由、不读角色常量
 *   (spec「装配与展示分离」:组件只接受数据与回调);底层 antd `Menu` 的属性也不外露;
 * - 收窄:内部实现换成 antd `Menu`,选中态交给 `selectedKeys` 受控;但 antd 只渲染
 *   `ul[role=menu]`、选中态只有 class,故外层保留 `<nav aria-label>` 地标,并给菜单项补
 *   `data-item-key` / `data-selected` / `aria-current="page"`(design.md D3);
 *   折叠态用 `inlineCollapsed` + 视觉隐藏 label,菜单项文字隐藏但可访问名称保留,
 *   分组标题与 `data-group-key` 不丢失;
 * - 断言:`role=navigation` 地标可命中、当前项 `aria-current="page"` 与
 *   `data-item-key`/`data-selected`、折叠态分组标题与菜单项名称、`ariaLabel` 覆盖
 *   (SideNav.test.tsx)。
 *
 * 结构尺寸:宽度与折叠入口由父级 `Sider` 承担(design.md D1/D5),本组件只铺满容器,
 * 不再自持 200/64 固定宽度;颜色/边框仍全取令牌。
 */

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

/**
 * 菜单项/分组在 antd 语义之外还要携带的断言属性(design.md D3)。
 *
 * antd 的 `ItemType` 不声明这几个属性,但 rc-menu 会把未知属性原样透传到对应的
 * `li[role=menuitem]` / 分组 `li`,故用交叉类型登记,避免在组装处写 `any`。
 * `aria-current` 落在菜单项本身(而不是 label 内层 span):它是可聚焦项,读屏据此播报
 * 「当前页」;label 内层 span 只负责折叠态的视觉隐藏。
 */
type SideNavAntdItem = NonNullable<MenuProps['items']>[number] & {
  'data-item-key'?: string
  'data-selected'?: 'true'
  'aria-current'?: 'page'
  'data-group-key'?: string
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

  // 注册表分组 → antd Menu 的 items;分组键加前缀,避免与条目 key 在同一菜单内撞键
  const items: MenuProps['items'] = groups.map((group) => {
    const groupItem: SideNavAntdItem = {
      type: 'group' as const,
      key: `group:${group.key}`,
      label: group.label,
      'data-group-key': group.key,
      children: group.items.map((item) => {
        const selected = item.key === selectedKey
        const menuItem: SideNavAntdItem = {
          type: 'item' as const,
          key: item.key,
          label: <span style={collapsed ? VISUALLY_HIDDEN : undefined}>{item.label}</span>,
          'data-item-key': item.key,
          'data-selected': selected ? ('true' as const) : undefined,
          'aria-current': selected ? ('page' as const) : undefined,
        }
        return menuItem
      }),
    }
    return groupItem
  })

  return (
    <nav
      aria-label={ariaLabel}
      data-testid={testId}
      data-collapsed={collapsed ? 'true' : undefined}
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        overflowY: 'auto',
        background: token.colorBgContainer,
        borderRight: `1px solid ${token.colorBorder}`,
      }}
    >
      <Menu
        mode="inline"
        inlineCollapsed={collapsed}
        selectedKeys={selectedKey === undefined ? [] : [selectedKey]}
        items={items}
        onClick={({ key }) => onSelect?.(key)}
        style={{ width: '100%', borderInlineEnd: 'none' }}
      />
    </nav>
  )
}

export default SideNav