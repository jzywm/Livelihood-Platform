import { describe, expect, expectTypeOf, it } from 'vitest'
import type { acc, civic, delivery, profile, trade } from '../generated'
import type { ApiBody, ApiData } from './api-types'

/**
 * 工具类型(任务 2.1)的契约一致性:断言取到的类型与生成物里的契约类型逐字相同。
 *
 * 用例只选真实契约端点(路径与 schema 名都来自 `src/generated/*.d.ts`),
 * 若生成物重新生成后契约变了,这里会第一时间编译失败。
 */

describe('ApiData:200 响应体内 Envelope 的 data', () => {
  it('GET 集合:data 等于契约里的分页 schema', () => {
    expectTypeOf<ApiData<'/acc/wallet/flows', 'get'>>().toEqualTypeOf<
      acc.components['schemas']['WalletFlowPage']
    >()
    expectTypeOf<ApiData<'/trade/orders', 'get'>>().toEqualTypeOf<
      trade.components['schemas']['OrderPage']
    >()
  })

  it('GET 单项(带路径参数):data 等于契约里的单项 schema', () => {
    expectTypeOf<ApiData<'/acc/me', 'get'>>().toEqualTypeOf<
      acc.components['schemas']['Account']
    >()
    expectTypeOf<ApiData<'/civic/projects/{projectId}', 'get'>>().toEqualTypeOf<
      civic.components['schemas']['ProjectDetail']
    >()
  })

  it('POST:data 取 200 响应(不是 201,也不是错误响应)', () => {
    expectTypeOf<ApiData<'/trade/orders', 'post'>>().toEqualTypeOf<
      trade.components['schemas']['OrderSubmitResult']
    >()
    expectTypeOf<ApiData<'/delivery/orders/{orderId}/confirm', 'post'>>().toEqualTypeOf<
      delivery.components['schemas']['ConfirmResult']
    >()
  })

  it('内联响应体:data 是生成物里的内联对象类型', () => {
    const binding: ApiData<'/acc/wallet/bindings/{bindingId}', 'delete'> = {
      bindingId: 'bnd_9d8e7f6a5b4c',
      status: 'UNBOUND',
    }
    expect(binding.status).toBe('UNBOUND')
  })

  it('方法大小写不敏感', () => {
    expectTypeOf<ApiData<'/trade/orders', 'GET'>>().toEqualTypeOf<ApiData<'/trade/orders', 'get'>>()
  })

  it('方法不存在或无 200 响应时为 never', () => {
    expectTypeOf<ApiData<'/acc/captcha', 'delete'>>().toBeNever()
    expectTypeOf<ApiData<'/acc/captcha', 'put'>>().toBeNever()
  })
})

describe('ApiBody:requestBody 的 JSON 体', () => {
  it('POST 创建:body 等于契约里的请求体 schema', () => {
    expectTypeOf<ApiBody<'/trade/orders', 'post'>>().toEqualTypeOf<
      trade.components['schemas']['OrderCreateRequest']
    >()
    expectTypeOf<ApiBody<'/acc/captcha/verify', 'post'>>().toEqualTypeOf<
      acc.components['schemas']['CaptchaVerifyRequest']
    >()
  })

  it('GET / DELETE 一般没有请求体:结果为 never', () => {
    expectTypeOf<ApiBody<'/acc/captcha', 'get'>>().toBeNever()
    expectTypeOf<ApiBody<'/acc/wallet/bindings/{bindingId}', 'delete'>>().toBeNever()
  })

  it('PUT 的请求体同样取自生成物', () => {
    expectTypeOf<ApiBody<'/profile/me', 'put'>>().toEqualTypeOf<
      profile.components['schemas']['ProfileUpdateRequest']
    >()
    expectTypeOf<ApiData<'/profile/me', 'put'>>().toEqualTypeOf<
      profile.components['schemas']['ProfileUpdateResult']
    >()
  })
})