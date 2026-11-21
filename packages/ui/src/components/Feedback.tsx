import { App } from 'antd'
import { useMemo } from 'react'

/**
 * Feedback(轻提示 / 通知出口,spec「轻提示只承载即时的操作结果」,tasks 1.8)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:tone 与内容原样分发给 antd App 上下文实例 —— toast → `message[tone](content)`,
 *  notice → `notification[tone]({ message, description })`;自动消失时长、并发去重、portal
 *  层级与无障碍播报一律沿用底层既成行为(design.md D3 不自绘轻提示);
 * - 收窄:只暴露 toast / notice 两个方法、内容只收字符串 —— 轻提示只承载即时的操作结果,不承载
 *  需记忆 / 交互的内容(spec Requirement);MUST NOT 走 message.success 等静态方法(design.md D4:
 *  静态方法不消费 ConfigProvider 上下文,主题令牌会回落默认值);notice 不含 loading 档
 *  (notification 无该语义);返回对象经 useMemo 固定(依赖 [message, notification]),引用稳定;
 * - 断言:「toast 在 Provider 包裹下渲染轻提示」「令牌随主题生效(colorPrimary = designTokens.color.primary,App
 *  包裹不阻断 ConfigProvider)」「上下文实例不触发 Static function 告警」「notice 标题与正文经
 *  portal 可查」(Feedback.test.tsx)。
 */

/** 反馈出口:轻提示(自动消失的操作结果)与通知(标题 + 正文)两类 */
export interface FeedbackApi {
  /** 轻提示五档;loading 档由调用方在操作完成后自行销毁或覆盖 */
  toast(tone: 'success' | 'error' | 'warning' | 'info' | 'loading', content: string): void
  /** 通知四档;无 loading 档 */
  notice(tone: 'success' | 'error' | 'warning' | 'info', title: string, content: string): void
}

/**
 * 轻提示 / 通知的统一出口:内部经 antd `App.useApp()` 取上下文实例。
 * MUST 在 `UiThemeProvider` 内使用(其内挂载 antd App 容器,tasks 1.8);实例消费
 * ConfigProvider 主题令牌(design.md D4),业务侧禁止绕开本出口直用静态方法。
 */
export function useFeedback(): FeedbackApi {
  const { message, notification } = App.useApp()
  return useMemo<FeedbackApi>(
    () => ({
      // 五档与 MessageInstance 同名方法一一对应,内容原样透传
      toast: (tone, content) => {
        message[tone](content)
      },
      // 标题进 message、正文进 description;通知承载需停留查看的结果,轻提示承载即时的操作结果
      notice: (tone, title, content) => {
        notification[tone]({ message: title, description: content })
      },
    }),
    // 实例由 App 容器持有,引用稳定;仅在上下文重建时重算
    [message, notification],
  )
}
