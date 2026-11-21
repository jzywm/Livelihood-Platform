import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Drawer } from './Drawer'
import { designTokens } from '../tokens/tokens'

afterEach(cleanup)

describe('Drawer(抽屉容器,tasks 1.6)', () => {
  it('受控开合:open=false 内容不呈现,open=true 渲染,再次关闭后内容卸载', async () => {
    const onClose = vi.fn()
    const { rerender } = render(
      <Drawer open={false} onClose={onClose} title="店铺详情">
        <p>抽屉内容</p>
      </Drawer>,
    )
    expect(screen.queryByText('抽屉内容')).toBeNull()

    rerender(
      <Drawer open onClose={onClose} title="店铺详情">
        <p>抽屉内容</p>
      </Drawer>,
    )
    expect(await screen.findByText('抽屉内容')).toBeTruthy()
    expect(screen.getByTestId('drawer')).toBeTruthy()

    rerender(
      <Drawer open={false} onClose={onClose} title="店铺详情">
        <p>抽屉内容</p>
      </Drawer>,
    )
    // destroyOnHidden:关闭后内容卸载,不残留隐藏 DOM
    await waitFor(() => expect(screen.queryByText('抽屉内容')).toBeNull())
  })

  it('抽屉取本档圆角与阴影:内容层 16px / e3,且不叠 antd 缺省的 wrapper 阴影', async () => {
    render(
      <Drawer open onClose={() => {}} title="店铺详情">
        <p>抽屉内容</p>
      </Drawer>,
    )
    expect(await screen.findByText('抽屉内容')).toBeTruthy()

    // 圆角与阴影作用在内容层(.ant-drawer-content):antd 5 的 styles.content 可配面
    const content = document.querySelector('.ant-drawer-content') as HTMLElement
    expect(content).not.toBeNull()
    // 两档都取自令牌,不在组件里写死数值(spec Scenario「卡片与抽屉各取本档」)
    expect(content.style.borderRadius).toBe(designTokens.radius.overlay)
    expect(content.style.boxShadow).toBe(designTokens.shadow.e3)

    // antd 缺省阴影画在 wrapper 上;内容层已承担本档阴影,wrapper 不再叠第二层
    const wrapper = document.querySelector('.ant-drawer-content-wrapper') as HTMLElement
    expect(wrapper).not.toBeNull()
    expect(wrapper.style.boxShadow).toBe('none')
  })

  it('Esc 关闭触发回调:面板上按 Escape 走 onClose', async () => {
    const onClose = vi.fn()
    render(
      <Drawer open onClose={onClose} title="详情">
        <p>内容</p>
      </Drawer>,
    )
    expect(await screen.findByText('内容')).toBeTruthy()

    // rc-drawer 的 Esc 监听挂在面板元素上(DrawerPopup 的 onPanelKeyDown)
    const panel = document.querySelector('.ant-drawer-content') as HTMLElement
    expect(panel).not.toBeNull()
    fireEvent.keyDown(panel, { key: 'Escape', keyCode: 27 })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('打开时焦点进入容器:autoFocus 副作用对抽屉根节点发起 focus', async () => {
    // jsdom 时序限制(协调者探针实测):rc-drawer 的 autoFocus 副作用先于 Portal 父级把
    // 容器挂进 document(focus 调用时 isConnected=false),activeElement 断言在本环境不可达;
    // 故断言「组件未关闭底层 autoFocus,且 focus 目标为抽屉根节点(.ant-drawer,tabIndex=-1)」。
    const focusCalls: Array<{ className: string; preventScroll: boolean }> = []
    const focusSpy = vi
      .spyOn(HTMLElement.prototype, 'focus')
      .mockImplementation(function (this: HTMLElement, ...args: unknown[]) {
        focusCalls.push({
          className: String(this.className),
          preventScroll:
            (args[0] as { preventScroll?: boolean } | undefined)?.preventScroll === true,
        })
        return undefined
      })

    const { rerender } = render(
      <Drawer open={false} onClose={() => {}} title="详情">
        <p>内容</p>
      </Drawer>,
    )
    rerender(
      <Drawer open onClose={() => {}} title="详情">
        <p>内容</p>
      </Drawer>,
    )
    expect(await screen.findByText('内容')).toBeTruthy()
    focusSpy.mockRestore()

    const drawerFocus = focusCalls.find((call) => call.className.includes('ant-drawer'))
    expect(drawerFocus).toBeDefined()
    expect(drawerFocus?.preventScroll).toBe(true)
  })
})
