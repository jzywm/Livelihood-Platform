/**
 * 桌面运行时探针(openspec/changes/add-desktop-session-bootstrap design.md D2)。
 *
 * 唯一的判据是 preload 注入的 `window.desktop`:它只存在于 Electron 渲染进程,
 * 浏览器直开时不存在。MUST NOT 换成「构建期开关」或「按端口猜」(dev 5173 与预览端口
 * 都是普通浏览器也能访问的地址,按端口判定会在浏览器里静默启用启动续期)。
 *
 * 为什么浏览器里必须禁用:刷新令牌是「单次使用 + 轮换 + 重用检测」的,浏览器多标签页
 * 各自启动续期时,后到的标签重放已被轮换的旧凭据,服务端会吊销整族令牌。
 * 桌面端有单实例锁,不存在这个并发面。
 */
export interface DesktopRuntimeInfo {
  /** Node 的 `process.platform`,如 `win32` / `darwin` / `linux` */
  readonly platform: string
}

interface DesktopHost {
  readonly desktop?: DesktopRuntimeInfo
}

/**
 * 当前是否运行在桌面客户端里。判据取 preload 契约本身:存在 `window.desktop`
 * 且 `platform` 是非空字符串;被移除或被改写都按「非桌面」处理(退化方向是安全的:
 * 只是不做静默续期,用户仍可正常登录)。
 */
export function isDesktopRuntime(host: unknown = globalThis): boolean {
  const desktop = (host as DesktopHost | undefined)?.desktop
  if (typeof desktop !== 'object' || desktop === null) return false
  return typeof desktop.platform === 'string' && desktop.platform.length > 0
}
