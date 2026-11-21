/**
 * 联调场景开关(openspec/changes/add-frontend-api-layer 任务 5.2「页面四态可被验证」)。
 *
 * 四态与场景的对应:
 * | 页面四态 | 场景       | 触发方式                                    |
 * |---------|-----------|---------------------------------------------|
 * | 加载中   | `slow`    | 控制台 `mswMock.scenario('slow')`            |
 * | 有数据   | `success` | 缺省(不设置即为 success)                     |
 * | 空数据   | `empty`   | 控制台 `mswMock.scenario('empty')`           |
 * | 错误     | `error`   | 控制台 `mswMock.scenario('error')`           |
 *
 * 为什么用 localStorage 而不是新增环境变量:场景是**运行期**开关(验证四态时要来回切),
 * 每切一次都改 `.env` 并重启 dev server 不现实;新环境变量还要占一个 E-xx 编号。
 * 场景值写入 `localStorage['msw.scenario']`,刷新页面后仍生效,`mswMock.scenario('success')` 复位。
 */
import { delay } from 'msw'
import { fail } from './envelope'

/** 联调场景取值 */
export type MockScenario = 'success' | 'empty' | 'error' | 'slow'

/** 全部场景(供控制台提示与测试遍历) */
export const MOCK_SCENARIOS: readonly MockScenario[] = ['success', 'empty', 'error', 'slow']

const STORAGE_KEY = 'msw.scenario'

const isScenario = (value: unknown): value is MockScenario =>
  typeof value === 'string' && (MOCK_SCENARIOS as readonly string[]).includes(value)

/** 当前场景;值非法或读不到(隐私模式)时回落到 success */
export const mockScenario = (): MockScenario => {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    return isScenario(stored) ? stored : 'success'
  } catch {
    return 'success'
  }
}

/** 切换场景(null 等价于 success:清掉存储值) */
export const setMockScenario = (scenario: MockScenario | null): void => {
  try {
    if (scenario === null || scenario === 'success') window.localStorage.removeItem(STORAGE_KEY)
    else window.localStorage.setItem(STORAGE_KEY, scenario)
  } catch {
    // 存储不可用时不抛错:场景是开发便利,不应让页面挂掉
  }
}

/**
 * 场景在「取数据之前」的统一处理:
 * - `error` → 直接返回 5000 业务错误(页面进入错误态);
 * - `slow`  → 延迟后返回 null,调用方继续走正常数据(页面处于加载中);
 * - 其余     → 返回 null,不干预。
 */
export const applyScenario = async (): Promise<Response | null> => {
  const scenario = mockScenario()
  if (scenario === 'slow') {
    await delay(1500)
    return null
  }
  if (scenario === 'error') return fail(5000, '联调通道场景:模拟服务端内部错误')
  return null
}

/** `empty` 场景下把列表清空(分页字段保留,页面才能渲染「空数据」而不是报错) */
export const isEmptyScenario = (): boolean => mockScenario() === 'empty'