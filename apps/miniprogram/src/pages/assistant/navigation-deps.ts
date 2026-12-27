/**
 * 动作帧跳转的运行时装配(任务 2.7;R8:逻辑在 .ts,页面只做装配)。
 *
 * 把三件副作用接给 `action-frame.ts`:
 * - `/assist/navigate` 走统一请求出口(`../../request`),页面不出现 `uni.request`;
 * - 二次确认用 `uni.showModal`,取消 / 失败都按「不跳」处理(fail closed);
 * - 跳转按目标是否 tab 页分流:无 query 的 tab 页用 `uni.switchTab`,其余用 `uni.navigateTo`
 *   (switchTab 不支持 query);目标已在 `executeActionFrame` 里校验过白名单。
 */

import { request } from '../../request'
import { isTabRoute, normalizePath } from '../../router'
import type { ActionFrameDeps, NavigateResultLike } from './action-frame'

/** 确认弹窗标题(文案主体来自动作帧 / `NavigateResult.confirmText`) */
export const NAVIGATE_CONFIRM_TITLE = '确认跳转'

/** 组装真实副作用;单测直接给 `executeActionFrame` 注入替身,不经过本函数 */
export const createActionFrameDeps = (): ActionFrameDeps => ({
  resolveRoute: (intent) =>
    request<NavigateResultLike>('/assist/navigate', {
      method: 'POST',
      body: { intent },
    }),

  confirm: (content) =>
    new Promise<boolean>((resolve) => {
      uni.showModal({
        title: NAVIGATE_CONFIRM_TITLE,
        content,
        confirmText: '确认',
        cancelText: '取消',
        success: (result) => resolve(result.confirm === true),
        fail: () => resolve(false),
      })
    }),

  navigateTo: (url) => {
    if (!url.includes('?') && url === normalizePath(url) && isTabRoute(url)) {
      uni.switchTab({ url })
      return
    }
    uni.navigateTo({ url })
  },
})
