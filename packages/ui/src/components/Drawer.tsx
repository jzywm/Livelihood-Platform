import { Drawer as AntdDrawer } from 'antd'
import type { ReactNode } from 'react'
import { designTokens } from '../tokens/tokens'

/**
 * 抽屉容器(spec「该层必须覆盖 M1 页面所需的容器范围」,tasks 1.6)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:基于底层 Drawer 的 open/onClose/title/footer 四项核心语义;焦点管理、Esc 关闭、
 *   滚动锁定沿用底层实现(D3:交互语义不自绘);
 * - 收窄:placement 固定收窄为 right|left(助手抽屉与详情抽屉均为水平抽屉),缺省 right;
 *   width 缺省 360(`apps/docs/UI设计规范.md:189` 抽屉宽 360~400px 的下端,令牌层无宽度档,常量登记);
 *   关闭后内容卸载(destroyOnHidden),受控开合可被断言;不暴露其余底层属性;
 * - 视觉档位:圆角取 `designTokens.radius.overlay`(16px)、阴影取 `designTokens.shadow.e3`
 *   (spec「阴影与圆角分档由令牌承载」Scenario「卡片与抽屉各取本档」;UI设计规范.md:163-164)。
 *   落地用 antd 5 的真实可配面 `styles.content`(内容层 `.ant-drawer-content`)与 `styles.wrapper`
 *   (内容外层 `.ant-drawer-content-wrapper`),不覆写任何 `.ant-*` 全局类名、不改 `antdTheme` 的
 *   全局 `borderRadiusLG`(那会影响所有组件);
 * - 断言:「受控开合」「Esc 关闭触发回调」「打开时焦点进入容器」「内容层圆角 / 阴影取本档」
 *   (Drawer.test.tsx)。
 *
 * 抽屉只是容器:助手「问一问」等内容由调用方作为 children 传入,
 * `packages/assistant` 的建包触发条件不变(apps/docs/05 §1)。
 */
export interface DrawerProps {
  /** 受控开合 */
  open: boolean
  /** 关闭回调(Esc、关闭按钮、遮罩点击统一走这里) */
  onClose: () => void
  /** 抽屉标题 */
  title?: ReactNode
  /** 抽屉内容(助手、详情等由调用方填入) */
  children?: ReactNode
  /** 侧别,缺省 right(线框 README §1:助手为右侧抽屉) */
  placement?: 'right' | 'left'
  /** 宽度,缺省 360;结构尺寸常量,出处与登记见文件头 */
  width?: number | string
  /** 底部操作区 */
  footer?: ReactNode
  /** 断言定位标识 */
  testId?: string
}

/** 抽屉缺省宽度(UI设计规范.md:189 抽屉宽 360~400px 的下端;令牌层无宽度档,常量登记) */
const DRAWER_DEFAULT_WIDTH = 360

export function Drawer({
  open,
  onClose,
  title,
  children,
  placement = 'right',
  width = DRAWER_DEFAULT_WIDTH,
  footer,
  testId = 'drawer',
}: DrawerProps) {
  return (
    <AntdDrawer
      open={open}
      onClose={onClose}
      title={title}
      placement={placement}
      width={width}
      footer={footer}
      destroyOnHidden
      styles={{
        // 本档圆角:16px(UI设计规范.md:163「对话框 / 抽屉」),经令牌取值,不写裸数值
        content: {
          borderRadius: designTokens.radius.overlay,
          // 本档阴影:e3 仅用于抽屉 / 对话框 / 悬浮层(UI设计规范.md:164)
          boxShadow: designTokens.shadow.e3,
        },
        // antd 缺省把抽屉阴影画在内容层外层的 wrapper 上(主题的 boxShadowDrawer*);
        // 内容层已按 e3 取本档阴影,不关掉 wrapper 的缺省阴影会叠出第二层。`none` 是关键字。
        wrapper: { boxShadow: 'none' },
      }}
    >
      <div data-testid={testId}>{children}</div>
    </AntdDrawer>
  )
}

export default Drawer
