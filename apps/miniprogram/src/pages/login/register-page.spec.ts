/**
 * 登录页「注册」视图的装配层单测(openspec `add-demo-registration` tasks 2.1–2.4)。
 *
 * 页面只做装配:这里断言点击注册/登录切换、手机号非法不发请求、
 * 提交后先 verify 再 register、实名等待文案、成功回登录并预填、
 * 失败提示与重试入口、切回登录/卸载后停止轮询。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { configureSessionHooks, installMiniProgramTransport, setRequestLogger } from '../../request'
import type { RecordedUniCall } from '../../request/test-utils/fake-uni'
import { installFakeUni, uninstallFakeUni } from '../../request/test-utils/fake-uni'
import LoginPage from './index.vue'

const hooks = vi.hoisted(() => ({ onLoad: vi.fn() }))

vi.mock('@dcloudio/uni-app', () => ({
  onLoad: (callback: unknown) => hooks.onLoad(callback),
}))

const CAPTCHA_PATH = '/acc/captcha'
const CAPTCHA_VERIFY_PATH = '/acc/captcha/verify'
const REGISTER_PATH = '/acc/register'
const REALNAME_STATUS_PATH = '/acc/realname/status'

const successEnvelope = (data: unknown) => ({
  statusCode: 200,
  data: { code: 0, message: 'ok', data },
})

const challengeOf = (captchaId: string) => ({
  captchaId,
  type: 'IMAGE' as const,
  image: 'data:image/png;base64,AAAA',
  expireAt: '2026-12-29T10:35:00Z',
})

const installBackend = (options: { readonly statuses?: readonly string[] } = {}) => {
  let captchaSeq = 0
  let verifySeq = 0
  let registerSeq = 0
  let statusIndex = 0
  const statuses = [...(options.statuses ?? ['REALNAMED'])]
  return installFakeUni((call) => {
    const path = call.url.split('?')[0] ?? ''
    if (path === CAPTCHA_PATH && call.method === 'GET') {
      captchaSeq += 1
      return successEnvelope(challengeOf(`cap_${captchaSeq}`))
    }
    if (path === CAPTCHA_VERIFY_PATH && call.method === 'POST') {
      verifySeq += 1
      return successEnvelope({ success: true, verifyToken: `ct_${verifySeq}` })
    }
    if (path === REGISTER_PATH && call.method === 'POST') {
      registerSeq += 1
      return successEnvelope({
        bizId: `biz_${registerSeq}`,
        authorizeUrl: 'https://demo.invalid/realname',
        realNameStatus: 'REALNAMING',
      })
    }
    if (path === REALNAME_STATUS_PATH && call.method === 'GET') {
      const status = statuses[Math.min(statusIndex, statuses.length - 1)] ?? 'REALNAMING'
      statusIndex += 1
      return successEnvelope({ realNameStatus: status })
    }
    return { statusCode: 500, data: { code: 5000, message: `未预期的请求:${call.url}` } }
  })
}

const callsTo = (calls: readonly RecordedUniCall[], path: string): RecordedUniCall[] =>
  calls.filter((call) => call.url.split('?')[0] === path)

const waitForCall = async (
  calls: readonly RecordedUniCall[],
  path: string,
  count: number,
): Promise<void> => {
  await vi.waitFor(
    () => {
      expect(callsTo(calls, path).length).toBeGreaterThanOrEqual(count)
    },
    { timeout: 5000, interval: 25 },
  )
}

const loadPage = (): void => {
  const load = hooks.onLoad.mock.calls.at(-1)?.[0] as
    | ((query: Record<string, string>) => void)
    | undefined
  if (load === undefined) throw new Error('登录页未注册 onLoad 生命周期')
  load({})
}

type PageVm = {
  state: {
    mode: string
    mobile: string
    code: string
    registrationPhase: string
    successMessage: string | null
    message: string | null
    mobileError: string | null
  }
}

const mounted: Array<{ unmount: () => void }> = []

const mountPage = () => {
  const wrapper = mount(LoginPage)
  mounted.push(wrapper)
  return wrapper
}

const unmountPage = (wrapper: { unmount: () => void }): void => {
  const index = mounted.indexOf(wrapper)
  if (index >= 0) mounted.splice(index, 1)
  wrapper.unmount()
}

/** 挂载、进页取到挑战,并切到注册视图 */
const openRegister = async (fake: ReturnType<typeof installBackend>) => {
  const wrapper = mountPage()
  loadPage()
  await waitForCall(fake.calls, CAPTCHA_PATH, 1)
  await flushPromises()
  await wrapper.find('.login__tab--register').trigger('click')
  return wrapper
}

/** 填合法手机号 + 验证码并点击主按钮 */
const submitRegisterForm = async (
  wrapper: ReturnType<typeof mountPage>,
  fake: ReturnType<typeof installBackend>,
  code = '8A3F',
): Promise<void> => {
  const vm = wrapper.vm as unknown as PageVm
  vm.state.mobile = '13800138000'
  vm.state.code = code
  await flushPromises()
  await wrapper.find('.login__submit').trigger('click')
  await waitForCall(fake.calls, REGISTER_PATH, 1)
}

beforeEach(() => {
  setRequestLogger(() => {})
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
  installMiniProgramTransport()
})

afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.unmount()
  uninstallFakeUni()
  setRequestLogger(null)
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
  hooks.onLoad.mockClear()
})

describe('注册视图:同页切换与本地校验', () => {
  it('点击「注册」切到注册视图并显示固定消费者角色,点「登录」切回', async () => {
    const fake = installBackend()
    const wrapper = await openRegister(fake)
    const vm = wrapper.vm as unknown as PageVm

    expect(vm.state.mode).toBe('register')
    expect(wrapper.text()).toContain('注册角色：消费者（固定）')
    expect(wrapper.find('.login__submit').text()).toBe('注册')
    expect(callsTo(fake.calls, CAPTCHA_VERIFY_PATH)).toHaveLength(0)
    expect(callsTo(fake.calls, REGISTER_PATH)).toHaveLength(0)

    await wrapper.find('.login__tab--login').trigger('click')
    expect(vm.state.mode).toBe('login')
    expect(wrapper.text()).not.toContain('注册角色：消费者（固定）')
    expect(wrapper.find('.login__submit').text()).toBe('登录')
    expect(callsTo(fake.calls, REGISTER_PATH)).toHaveLength(0)
  })

  it('注册视图手机号非法时就地提示,不调用 verify/register', async () => {
    const fake = installBackend()
    const wrapper = await openRegister(fake)
    const vm = wrapper.vm as unknown as PageVm
    vm.state.mobile = '1380013800'
    vm.state.code = '8A3F'
    await flushPromises()
    await wrapper.find('.login__submit').trigger('click')
    await flushPromises()

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('请输入正确的 11 位手机号')
    }, { timeout: 2000, interval: 20 })
    expect(vm.state.mobileError).toBe('请输入正确的 11 位手机号')
    expect(callsTo(fake.calls, CAPTCHA_VERIFY_PATH)).toHaveLength(0)
    expect(callsTo(fake.calls, REGISTER_PATH)).toHaveLength(0)
    expect(callsTo(fake.calls, REALNAME_STATUS_PATH)).toHaveLength(0)
  })
})

describe('注册视图:提交、实名等待与结果', () => {
  it('提交后显示「实名认证中」;REALNAMED 后显示「注册成功」并回登录预填手机号', async () => {
    const fake = installBackend({ statuses: ['REALNAMED'] })
    const wrapper = await openRegister(fake)
    const vm = wrapper.vm as unknown as PageVm

    await submitRegisterForm(wrapper, fake)
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('实名认证中')
    }, { timeout: 3000, interval: 20 })

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('注册成功')
    }, { timeout: 5000, interval: 25 })
    await waitForCall(fake.calls, CAPTCHA_PATH, 2)
    await vi.waitFor(() => {
      expect(vm.state.mode).toBe('login')
    }, { timeout: 2000, interval: 20 })
    await flushPromises()

    expect(vm.state.successMessage).toBe('注册成功，请使用新手机号登录')
    expect(vm.state.mobile).toBe('13800138000')
    expect(vm.state.registrationPhase).toBe('idle')
    expect((wrapper.find('.login__input').element as HTMLInputElement).value).toBe('13800138000')
    expect(wrapper.find('.login__submit').text()).toBe('登录')

    const verify = callsTo(fake.calls, CAPTCHA_VERIFY_PATH)[0]
    const register = callsTo(fake.calls, REGISTER_PATH)[0]
    expect(verify?.method).toBe('POST')
    expect(JSON.parse(String(verify?.data))).toEqual({ captchaId: 'cap_1', code: '8A3F' })
    expect(register?.method).toBe('POST')
    expect(JSON.parse(String(register?.data))).toEqual({
      mobile: '13800138000',
      role: 'CONSUMER',
      captchaToken: 'ct_1',
    })
    expect(callsTo(fake.calls, '/acc/auth/miniprogram/login')).toHaveLength(0)
  }, 12_000)

  it('SUSPENDED 时显示失败与重试入口、不出现「注册成功」;点重试重新取挑战回到表单', async () => {
    const fake = installBackend({ statuses: ['SUSPENDED'] })
    const wrapper = await openRegister(fake)
    const vm = wrapper.vm as unknown as PageVm

    await submitRegisterForm(wrapper, fake)
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('实名认证已暂停，注册失败，请重试')
    }, { timeout: 5000, interval: 25 })

    expect(wrapper.text()).not.toContain('注册成功')
    expect(vm.state.registrationPhase).toBe('failed')
    expect(vm.state.successMessage).toBeNull()
    expect(wrapper.find('.login__retry').exists()).toBe(true)
    expect(wrapper.find('.login__submit').exists()).toBe(false)
    expect(callsTo(fake.calls, CAPTCHA_PATH)).toHaveLength(1)

    await wrapper.find('.login__retry').trigger('click')
    await waitForCall(fake.calls, CAPTCHA_PATH, 2)
    await vi.waitFor(() => {
      expect(wrapper.find('.login__submit').exists()).toBe(true)
    }, { timeout: 3000, interval: 20 })
    expect(wrapper.text()).not.toContain('实名认证已暂停')
    expect(wrapper.text()).not.toContain('注册成功')
    expect(vm.state.registrationPhase).toBe('idle')
    expect(vm.state.mobile).toBe('13800138000')
  }, 12_000)

  it('切回登录视图会停止实名轮询', async () => {
    const fake = installBackend({ statuses: ['REALNAMING'] })
    const wrapper = await openRegister(fake)
    const vm = wrapper.vm as unknown as PageVm
    await submitRegisterForm(wrapper, fake)
    await vi.waitFor(() => {
      expect(vm.state.registrationPhase).toBe('polling')
    }, { timeout: 3000, interval: 20 })

    await wrapper.find('.login__tab--login').trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 1200))
    expect(callsTo(fake.calls, REALNAME_STATUS_PATH)).toHaveLength(0)
    expect(vm.state.mode).toBe('login')
    expect(vm.state.registrationPhase).toBe('idle')
    expect(wrapper.text()).not.toContain('注册成功')
  }, 12_000)

  it('页面卸载会停止实名轮询', async () => {
    const fake = installBackend({ statuses: ['REALNAMING'] })
    const wrapper = await openRegister(fake)
    const vm = wrapper.vm as unknown as PageVm
    await submitRegisterForm(wrapper, fake)
    await vi.waitFor(() => {
      expect(vm.state.registrationPhase).toBe('polling')
    }, { timeout: 3000, interval: 20 })

    unmountPage(wrapper)
    await new Promise((resolve) => setTimeout(resolve, 1200))
    expect(callsTo(fake.calls, REALNAME_STATUS_PATH)).toHaveLength(0)
  }, 12_000)
})
