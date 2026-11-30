/**
 * P-01 登录页装配层单测(任务 2.1;G36-T1:补页面级字面量断言)。
 *
 * 只验**渲染出来的字面量**与**点击后的真实请求**,不复述逻辑层的行为:
 * - 校验失败后主按钮文案按字面量断言「重新获取验证码」——不引用 `./logic` 的任何常量,
 *   否则实现常量改错/改文案时用例照样绿,断言等于自证;
 * - 校验失败提示同样写字面量(不引用 `CAPTCHA_VERIFY_FAILED_MESSAGE`);
 * - 点该按钮必须真发一次 `GET /acc/captcha`(经统一请求层 → 假 `uni.request`),
 *   证明「重新获取」不是只翻本地状态。
 *
 * 逻辑层用例(票据一次性、落点、手机号 pattern)在 `logic.spec.ts`,这里不重复。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { configureSessionHooks, installMiniProgramTransport, setRequestLogger } from '../../request'
import type { RecordedUniCall } from '../../request/test-utils/fake-uni'
import { installFakeUni, uninstallFakeUni } from '../../request/test-utils/fake-uni'
import LoginPage from './index.vue'

/**
 * `@dcloudio/uni-app` 的运行时在 vitest(jsdom + 纯 Vue)下不可用,
 * 页面生命周期在这里只记录回调,由用例手动触发一次 onLoad(等价于小程序进入本页)。
 */
const hooks = vi.hoisted(() => ({ onLoad: vi.fn() }))

vi.mock('@dcloudio/uni-app', () => ({
  onLoad: (callback: unknown) => hooks.onLoad(callback),
}))

/** 契约 `CaptchaChallenge`(IMAGE 分支) */
const CHALLENGE = {
  captchaId: 'cap_page_1',
  type: 'IMAGE' as const,
  backgroundImage: 'data:image/png;base64,AAAA',
  expireAt: '2026-01-15T10:35:00Z',
}

/** 契约 path 的字面量(不从 `./params` 取常量,避免请求路径也自证) */
const CAPTCHA_URL_PATH = '/acc/captcha'
const CAPTCHA_VERIFY_URL_PATH = '/acc/captcha/verify'
const LOGIN_URL_PATH = '/acc/auth/miniprogram/login'

const successEnvelope = (data: unknown) => ({
  statusCode: 200,
  data: { code: 0, message: 'ok', data },
})

/** 一次被记录的 uni.request 的实际 path(去掉 query 串) */
const pathOf = (call: RecordedUniCall): string => call.url.split('?')[0] ?? call.url

/**
 * 假后端:挑战可取,校验恒失败(`success=false`,即答案错误/挑战过期),
 * 登录端点一旦被调用就回 500,用例据此断言「失败态没有乱发登录请求」。
 */
const installBackend = () =>
  installFakeUni((call) => {
    const path = call.url.split('?')[0] ?? ''
    if (path === CAPTCHA_URL_PATH && call.method === 'GET') return successEnvelope(CHALLENGE)
    if (path === CAPTCHA_VERIFY_URL_PATH && call.method === 'POST') {
      return successEnvelope({ success: false })
    }
    return { statusCode: 500, data: { code: 5000, message: `未预期的请求:${call.url}` } }
  })

const callsTo = (calls: readonly RecordedUniCall[], path: string): RecordedUniCall[] =>
  calls.filter((call) => pathOf(call) === path)

/** 等到假 `uni.request` 真的收到第 `count` 次目标 path 的调用(请求链路是异步的,不只 flush 微任务) */
const waitForCall = async (
  calls: readonly RecordedUniCall[],
  path: string,
  count: number,
): Promise<void> => {
  await vi.waitFor(
    () => {
      expect(callsTo(calls, path).length).toBeGreaterThanOrEqual(count)
    },
    { timeout: 4000, interval: 25 },
  )
}

describe('P-01 登录页:校验失败后的主按钮与重新获取入口(G36-T1)', () => {
  beforeEach(() => {
    setRequestLogger(() => {})
    configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
    installMiniProgramTransport()
  })

  afterEach(() => {
    uninstallFakeUni()
    setRequestLogger(null)
    configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
    hooks.onLoad.mockClear()
  })

  it('主按钮出现字面量「重新获取验证码」、提示为字面量文案,点击后真发 GET /acc/captcha', async () => {
    const fake = installBackend()
    const wrapper = mount(LoginPage)

    // 等价于小程序进入本页:onLoad({}) → 取一次挑战
    const load = hooks.onLoad.mock.calls[0]?.[0] as
      | ((query: Record<string, string>) => void)
      | undefined
    if (load === undefined) throw new Error('登录页未注册 onLoad 生命周期')
    load({})
    // 请求层首次发请求时才动态加载传输库(`@minsheng/api-client` 的按需加载),
    // 所以不能只 flush 一次微任务:等真实请求落到假 `uni.request` 上再断言。
    await waitForCall(fake.calls, CAPTCHA_URL_PATH, 1)

    // 填表并提交:手机号合法、答案错误 → 校验接口返回 success=false。
    // 表单值走组件状态而不是原生 input:jsdom 里 `<input type="number">` 的 v-model
    // 会被 Vue 自动转成 number,而 uni-app 运行时的 input 组件给的是字符串;
    // 本用例要验的是「按钮点击 → 真实请求」,不验输入绑定。
    const vm = wrapper.vm as unknown as { state: { mobile: string; code: string } }
    vm.state.mobile = '13800138000'
    vm.state.code = 'WRONG'
    await flushPromises()
    await wrapper.find('.login__submit').trigger('click')
    await waitForCall(fake.calls, CAPTCHA_VERIFY_URL_PATH, 1)
    await flushPromises()

    // 页面级字面量断言:按钮文案与失败提示都不是从实现常量里取期望值
    expect(wrapper.find('.login__submit').text()).toBe('重新获取验证码')
    expect(wrapper.text()).toContain('验证码不正确或已过期，请重新获取')
    expect(callsTo(fake.calls, CAPTCHA_VERIFY_URL_PATH)).toHaveLength(1)
    expect(callsTo(fake.calls, LOGIN_URL_PATH)).toHaveLength(0)

    // 点「重新获取验证码」:必须真的再发一次 GET /acc/captcha,而不是只把本地状态翻回去
    const before = callsTo(fake.calls, CAPTCHA_URL_PATH).length
    await wrapper.find('.login__submit').trigger('click')
    await waitForCall(fake.calls, CAPTCHA_URL_PATH, before + 1)
    await flushPromises()

    const captchaCalls = callsTo(fake.calls, CAPTCHA_URL_PATH)
    expect(captchaCalls).toHaveLength(before + 1)
    const refetched = captchaCalls[captchaCalls.length - 1]
    expect(refetched?.method).toBe('GET')
    expect(refetched?.url.split('?')[0]).toBe(CAPTCHA_URL_PATH)
    expect(refetched?.url).toContain('/acc/captcha')
    expect(refetched?.url).toContain('type=IMAGE')
    // 新挑战到手后入口消失,主按钮回到「登录」
    expect(wrapper.find('.login__submit').text()).toBe('登录')
    expect(callsTo(fake.calls, LOGIN_URL_PATH)).toHaveLength(0)
    // 本用例走真实请求链路(首次发请求会动态加载传输库),并行满负载时给足等待上限
  }, 15_000)
})
