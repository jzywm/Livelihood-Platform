import { theme } from 'antd'
import { useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { UiThemeProvider, useFeedback } from '../index'
import { designTokens } from '../tokens/tokens'
import type { FeedbackApi } from '../index'

afterEach(cleanup)

/**
 * 反馈探针:挂载即经 useFeedback() 触发动作,模拟「操作完成 → 弹轻提示 / 通知」的真实时序。
 * 调用点写在 useEffect 里(而非 render 期直接调),与业务代码的真实调用点一致。
 */
function FeedbackProbe({ action }: { action: (api: FeedbackApi) => void }) {
  const feedback = useFeedback()
  useEffect(() => {
    action(feedback)
  }, [action, feedback])
  return <p>探针</p>
}

/** 令牌探针:读当前上下文的 colorPrimary,验证 App 包裹不阻断 ConfigProvider 注入 */
function ColorPrimaryProbe() {
  const { token } = theme.useToken()
  return <p data-testid="color-primary-probe">{token.colorPrimary}</p>
}

/** tasks 1.8 的四条验证口径(全部在 UiThemeProvider 包裹下) */
describe('Feedback(轻提示 / 通知出口,tasks 1.8)', () => {
  it('toast 在 Provider 包裹下渲染轻提示', async () => {
    render(
      <UiThemeProvider>
        <FeedbackProbe action={(api) => api.toast('success', '已保存')} />
      </UiThemeProvider>,
    )

    expect(await screen.findByText('已保存')).toBeTruthy()
  })

  it('令牌随主题生效:App 包裹不阻断 ConfigProvider 上下文', () => {
    render(
      <UiThemeProvider>
        <ColorPrimaryProbe />
      </UiThemeProvider>,
    )

    // 期望值取自 tokens.ts 的 designTokens.color.primary(不写字面色值);若上下文被 App 阻断,会回落 antd 默认蓝 #1677ff。
    // antd 主题算法会把令牌色值归一化为小写十六进制,而令牌源文件是大写——按语义色值比较
    // (双侧小写归一),不断言字面拼写;上下文阻断时因色值不同仍然失败,断言语义不弱化。
    expect(screen.getByTestId('color-primary-probe').textContent?.toLowerCase()).toBe(
      designTokens.color.primary.toLowerCase(),
    )
  })

  it('上下文实例不触发静态方法告警:console.error / console.warn 无 Static function 调用', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    render(
      <UiThemeProvider>
        <FeedbackProbe
          action={(api) => {
            api.toast('success', '已保存')
            api.notice('info', '通知标题', '通知内容')
          }}
        />
      </UiThemeProvider>,
    )
    // 等两类反馈都真正渲染后再收口检查,避免竞态漏检
    expect(await screen.findByText('已保存')).toBeTruthy()
    expect(await screen.findByText('通知标题')).toBeTruthy()

    const logged = [...errorSpy.mock.calls, ...warnSpy.mock.calls].flat().map((value) => String(value))
    expect(logged.some((text) => text.includes('Static function'))).toBe(false)

    errorSpy.mockRestore()
    warnSpy.mockRestore()
  })

  it('notice 渲染通知:标题与正文经 portal 出现在 document', async () => {
    render(
      <UiThemeProvider>
        <FeedbackProbe action={(api) => api.notice('info', '通知标题', '通知内容')} />
      </UiThemeProvider>,
    )

    expect(await screen.findByText('通知标题')).toBeTruthy()
    expect(screen.getByText('通知内容')).toBeTruthy()
  })
})
