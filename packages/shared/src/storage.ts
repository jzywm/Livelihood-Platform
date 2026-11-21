/**
 * 本地存储包装 —— 纯函数层(openspec/changes/add-frontend-utils tasks 2.6、design.md D6)。
 *
 * 依据 apps/docs/06 §2「敏感信息不写进 localStorage/sessionStorage」与 spec
 * 「本地存储 MUST 只允许白名单键」:
 * - 只放行 `msz:intent:` 前缀的键(幂等意图记录,D6),其余键在开发/测试环境直接抛错,
 *   生产环境静默忽略并返回 null / void——生产不因越界写入中断用户流程,但也不写入;
 * - 底层用 `sessionStorage`(D6:随标签页销毁,暴露面小于 localStorage);
 * - 本模块不读鉴权令牌、不写任何敏感明文:意图记录只存键与状态,请求明文由意图层另行约束(D4);
 * - 存储不可用(隐私模式/配额满)时降级为不持久化,不抛错。
 */

/** 唯一放行的键空间前缀(design.md D6) */
export const INTENT_KEY_PREFIX = 'msz:intent:'

/** 只依赖三个方法,便于用例注入内存实现与故意失败的实现 */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** 包装后的存储:接口与 Storage 的三个方法同形,便于替换 */
export interface SafeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/**
 * 键白名单:必须命中 `msz:intent:` 前缀且后缀非空。
 * 后缀为空(`msz:intent:`)会退化成整个键空间共用一个槽位,同样拒绝。
 */
export function isAllowedStorageKey(key: string | null | undefined): boolean {
  if (key === null || key === undefined) return false
  return key.startsWith(INTENT_KEY_PREFIX) && key.length > INTENT_KEY_PREFIX.length
}

interface ViteEnvLike {
  readonly DEV?: boolean
}

interface NodeProcessLike {
  readonly env?: Record<string, string | undefined>
}

/**
 * 是否开发或测试环境:Vite 注入的 `import.meta.env.DEV`,或 Node 侧 `NODE_ENV === 'test'`
 * (Vitest 另置 `VITEST=true`,作为 jsdom 环境下的补充判据)。
 * 两者都读不到时按生产处理(静默忽略),避免在未知环境把异常抛给终端用户。
 */
export function isDevOrTestEnv(): boolean {
  const viteEnv = (import.meta as unknown as { env?: ViteEnvLike }).env
  if (viteEnv?.DEV === true) return true
  const processEnv = (globalThis as unknown as { process?: NodeProcessLike }).process?.env
  return processEnv?.NODE_ENV === 'test' || processEnv?.VITEST === 'true'
}

/** 缺省底层存储:sessionStorage(D6);不可用时返回 undefined 走「不持久化」分支 */
const resolveDefaultStore = (): StorageLike | undefined => {
  try {
    return (globalThis as unknown as { sessionStorage?: StorageLike }).sessionStorage
  } catch {
    return undefined
  }
}

/** 存储访问一律兜底:配额满/隐私模式/被禁用都不应打断页面 */
const runSafely = <T>(operation: () => T, fallback: T): T => {
  try {
    return operation()
  } catch {
    return fallback
  }
}

/**
 * 越界键的处理:开发/测试抛错(让门禁与用例尽早发现),生产静默忽略。
 * 抛错信息里带白名单前缀与文档出处,便于定位调用点。
 */
const handleDisallowedKey = (key: string, strict: boolean): void => {
  if (!strict) return
  throw new Error(
    `safeStorage 拒绝非白名单键：${key}（仅允许 ${INTENT_KEY_PREFIX} 前缀，见 apps/docs/06-安全与合规约束.md §2）`,
  )
}

/**
 * 构造包装存储。`store` 省略时用 sessionStorage;`strict` 省略时按 `isDevOrTestEnv()`。
 * 用例可显式注入内存实现与 strict 开关,使「开发抛错/生产静默」两条分支都可断言。
 */
export function createSafeStorage(store?: StorageLike, strict: boolean = isDevOrTestEnv()): SafeStorage {
  const resolveStore = (): StorageLike | undefined => store ?? resolveDefaultStore()

  return {
    getItem(key: string): string | null {
      if (!isAllowedStorageKey(key)) {
        handleDisallowedKey(key, strict)
        return null
      }
      const target = resolveStore()
      if (target === undefined) return null
      return runSafely(() => target.getItem(key), null)
    },

    setItem(key: string, value: string): void {
      if (!isAllowedStorageKey(key)) {
        handleDisallowedKey(key, strict)
        return
      }
      const target = resolveStore()
      if (target === undefined) return
      runSafely(() => {
        target.setItem(key, value)
      }, undefined)
    },

    removeItem(key: string): void {
      if (!isAllowedStorageKey(key)) {
        handleDisallowedKey(key, strict)
        return
      }
      const target = resolveStore()
      if (target === undefined) return
      runSafely(() => {
        target.removeItem(key)
      }, undefined)
    },
  }
}

/** 应用默认使用的包装存储:sessionStorage + 当前环境判定 */
export const safeStorage: SafeStorage = createSafeStorage()
