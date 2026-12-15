import { describe, expect, it } from 'vitest'
import { isDesktopRuntime } from './desktopRuntime'

/**
 * 桌面运行时探针(add-desktop-session-bootstrap tasks 2.1)。
 * 语义边界:只认 preload 契约 `window.desktop.platform`,任何退化都按「非桌面」处理,
 * 因为「误判为桌面」会让浏览器多标签并发轮换刷新凭据、触发服务端重用检测整族吊销。
 */
describe('isDesktopRuntime', () => {
  it('preload 注入了 window.desktop.platform 时判定为桌面运行时', () => {
    expect(isDesktopRuntime({ desktop: { platform: 'win32' } })).toBe(true)
    expect(isDesktopRuntime({ desktop: { platform: 'darwin' } })).toBe(true)
  })

  it('浏览器直开(window.desktop 缺失)判定为非桌面', () => {
    expect(isDesktopRuntime({})).toBe(false)
    expect(isDesktopRuntime({ desktop: undefined })).toBe(false)
    expect(isDesktopRuntime({ desktop: null })).toBe(false)
  })

  it('platform 缺失或非字符串时按非桌面处理(退化方向安全)', () => {
    expect(isDesktopRuntime({ desktop: {} })).toBe(false)
    expect(isDesktopRuntime({ desktop: { platform: 123 } })).toBe(false)
    expect(isDesktopRuntime({ desktop: { platform: '' } })).toBe(false)
    expect(isDesktopRuntime({ desktop: 'win32' })).toBe(false)
  })

  it('不传参数时取 globalThis:jsdom 的 window 上没有注入,判为非桌面', () => {
    expect(isDesktopRuntime()).toBe(false)
  })
})
