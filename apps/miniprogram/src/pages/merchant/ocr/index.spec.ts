/**
 * P-08 页面装配单测(任务 2.9;R8:`.vue` 只装配,逻辑在 `ocr.ts` / `use-ocr.ts`)。
 *
 * 只验装配接得对:入口标题、上传区控件、提交按钮初始不可点、`onHide` / `onUnload`
 * 生命周期已注册,以及**首次进入不会自动提交 OCR 任务**(R-05/C8 只标记不决策)。
 * 三档渲染与轮询行为分别由 `OcrResultView.spec.ts` / `use-ocr.spec.ts` 覆盖。
 */

import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'

/** `usePageGuard` 与页面生命周期都依赖它;jsdom 下不真实注册,只记录回调 */
const hooks = vi.hoisted(() => ({
  onLoad: vi.fn(),
  onShow: vi.fn(),
  onHide: vi.fn(),
  onUnload: vi.fn(),
}))

vi.mock('@dcloudio/uni-app', () => ({
  onLoad: (callback: unknown) => hooks.onLoad(callback),
  onShow: (callback: unknown) => hooks.onShow(callback),
  onHide: (callback: unknown) => hooks.onHide(callback),
  onUnload: (callback: unknown) => hooks.onUnload(callback),
}))

/** 页面首屏不该发任何请求;这里把统一请求出口换成记录器,断言调用次数为 0 */
vi.mock('../../../request', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../request')>()
  return { ...actual, request: vi.fn() }
})

import { request } from '../../../request'
import OcrPage from './index.vue'

describe('P-08 页面装配', () => {
  it('渲染上传区与标题，提交按钮在未选图片时不可点', () => {
    const wrapper = mount(OcrPage)

    expect(wrapper.find('.ocr-page__title').text()).toBe('证照上传')
    expect(wrapper.find('[data-region="upload"]').exists()).toBe(true)
    expect(wrapper.find('.ocr-page__submit').attributes('disabled')).toBeDefined()
    expect(wrapper.find('.ocr-page__hint').text()).toContain('先选择一张证照图片')
    expect(wrapper.text()).toContain('AI 只标记')
  })

  it('证照类型只有契约 DocType 的三个值', () => {
    const wrapper = mount(OcrPage)
    const buttons = wrapper.findAll('.ocr-page__doc')

    expect(buttons.map((button) => button.attributes('data-doc-type'))).toEqual([
      'BUSINESS_LICENSE',
      'PERMIT',
      'INSPECTION_REPORT',
    ])
  })

  it('首次进入不自动提交任务，也不发任何请求(AI 只标记不决策)', () => {
    mount(OcrPage)

    expect(request).not.toHaveBeenCalled()
  })

  it('onHide / onUnload 生命周期已接到状态机(隐藏与卸载都会清理定时器)', () => {
    mount(OcrPage)

    expect(hooks.onLoad).toHaveBeenCalled()
    expect(hooks.onShow).toHaveBeenCalled()
    expect(hooks.onHide).toHaveBeenCalled()
    expect(hooks.onUnload).toHaveBeenCalled()
    for (const hook of [hooks.onHide, hooks.onUnload]) {
      expect(typeof hook.mock.calls[0]?.[0]).toBe('function')
    }
  })
})
