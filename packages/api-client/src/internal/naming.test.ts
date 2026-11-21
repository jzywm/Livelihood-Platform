import { describe, expect, it } from 'vitest'
import {
  ACTION_SEGMENTS,
  deriveEndpointName,
  deriveEndpointNames,
  endpointKey,
  nameOverrides,
} from './naming'
import type { EndpointOperation, HttpMethod } from './naming'

/**
 * 命名派生器(任务 2.2)的规则覆盖:GET 集合 / GET 单项 / POST 创建 / POST 动作 /
 * PUT / PATCH / DELETE 六类 + 同名冲突后缀 + 覆写表优先。
 *
 * PATCH 在 14 份契约里暂无 operation(实测 0 处),规则仍按 design.md D3 成套实现,
 * 这里用契约风格的路径断言,等服务补上 PATCH 时无需改派生器。
 */

const namesOf = (operations: readonly EndpointOperation[]): readonly string[] =>
  deriveEndpointNames(operations).map((endpoint) => endpoint.name)

describe('deriveEndpointName:六类规则', () => {
  it('GET 集合(无路径参数)→ list*', () => {
    expect(deriveEndpointName('GET', '/acc/wallet/flows')).toBe('listWalletFlows')
    expect(deriveEndpointName('GET', '/trade/orders')).toBe('listOrders')
    expect(deriveEndpointName('GET', '/delivery/ops/riders/candidates')).toBe(
      'listOpsRidersCandidates',
    )
  })

  it('GET 单项(含路径参数)→ get*,参数段不进入函数名', () => {
    expect(deriveEndpointName('GET', '/civic/projects/{projectId}')).toBe('getProjects')
    expect(deriveEndpointName('GET', '/aicore/tasks/{taskId}')).toBe('getTasks')
    expect(deriveEndpointName('GET', '/trace/scan/{code}')).toBe('getScan')
    // 参数段之后的路径段保留,kebab 转 PascalCase
    expect(deriveEndpointName('GET', '/delivery/orders/{orderId}/rider-location')).toBe(
      'getOrdersRiderLocation',
    )
  })

  it('POST 创建(末段不是动作段)→ create*', () => {
    expect(deriveEndpointName('POST', '/trade/orders')).toBe('createOrders')
    expect(deriveEndpointName('POST', '/civic/projects')).toBe('createProjects')
    // design.md Risks 里的示例:POST /emp/attendance/makeup 派生为 create* 系
    expect(deriveEndpointName('POST', '/emp/attendance/makeup')).toBe('createAttendanceMakeup')
  })

  it('POST 动作(末段命中动作段)→ 动作动词 + 资源段', () => {
    expect(deriveEndpointName('POST', '/trade/orders/{orderId}/ship')).toBe('shipOrders')
    expect(deriveEndpointName('POST', '/delivery/orders/{orderId}/confirm')).toBe('confirmOrders')
    expect(deriveEndpointName('POST', '/acc/wallet/bind')).toBe('bindWallet')
    expect(deriveEndpointName('POST', '/acc/captcha/verify')).toBe('verifyCaptcha')
    expect(deriveEndpointName('POST', '/delivery/ops/orders/{orderId}/reassign')).toBe(
      'reassignOpsOrders',
    )
    // 动作短语:kebab 段先转驼峰
    expect(deriveEndpointName('POST', '/trade/returns/{returnId}/ship-back')).toBe(
      'shipBackReturns',
    )
    expect(deriveEndpointName('POST', '/trade/order/age-check')).toBe('ageCheckOrder')
    // 动作段就是路径末段且没有资源段(如 /acc/register):函数名即动作词
    expect(deriveEndpointName('POST', '/assist/chat')).toBe('chat')
    expect(deriveEndpointName('POST', '/acc/register')).toBe('register')
  })

  it('PUT → update*', () => {
    expect(deriveEndpointName('PUT', '/cred/merchants/{merchantId}')).toBe('updateMerchants')
    expect(deriveEndpointName('PUT', '/profile/me')).toBe('updateMe')
  })

  it('PATCH → patch*', () => {
    expect(deriveEndpointName('PATCH', '/profile/me')).toBe('patchMe')
    expect(deriveEndpointName('PATCH', '/civic/projects/{projectId}/progress')).toBe(
      'patchProjectsProgress',
    )
  })

  it('DELETE → remove*', () => {
    expect(deriveEndpointName('DELETE', '/profile/me')).toBe('removeMe')
    expect(deriveEndpointName('DELETE', '/acc/wallet/bindings/{bindingId}')).toBe(
      'removeWalletBindings',
    )
  })

  it('方法大小写不敏感,未知方法与非法路径直接失败', () => {
    expect(deriveEndpointName('get', '/acc/me')).toBe(deriveEndpointName('GET', '/acc/me'))
    expect(endpointKey('get', '/acc/me')).toBe('GET /acc/me')
    expect(() => deriveEndpointName('GET', 'acc/me')).toThrow(/必须以 \/ 开头/)
    expect(() => deriveEndpointName('FETCH' as unknown as HttpMethod, '/acc/me')).toThrow(
      /未知的 HTTP 方法/,
    )
  })

  it('不足两段的路径不丢弃首段(没有服务前缀)', () => {
    expect(deriveEndpointName('GET', '/health')).toBe('listHealth')
  })
})

describe('deriveEndpointNames:同名冲突后缀与覆写', () => {
  it('同名冲突按 (路径, 方法) 码点序确定性加后缀', () => {
    const operations: readonly EndpointOperation[] = [
      { method: 'GET', path: '/demo/orders/{quoteId}' },
      { method: 'GET', path: '/demo/orders/{orderId}' },
    ]
    // 路径码点序:{orderId} < {quoteId},故 orderId 保留原名
    expect(namesOf(operations)).toEqual(['getOrders2', 'getOrders'])
  })

  it('三段冲突依次追加 2、3', () => {
    const operations: readonly EndpointOperation[] = [
      { method: 'GET', path: '/demo/orders/{quoteId}' },
      { method: 'GET', path: '/demo/orders/{id}' },
      { method: 'GET', path: '/demo/orders/{orderId}' },
    ]
    expect(namesOf(operations)).toEqual(['getOrders3', 'getOrders', 'getOrders2'])
  })

  it('后缀名与其它端点的原名撞车时继续递增', () => {
    const operations: readonly EndpointOperation[] = [
      // /demo/orders2/{orderId} 的派生名正好是 getOrders2,占用了 2 号后缀
      { method: 'GET', path: '/demo/orders2/{orderId}' },
      { method: 'GET', path: '/demo/orders/{orderId}' },
      { method: 'GET', path: '/demo/orders/{quoteId}' },
    ]
    const names = namesOf(operations)
    expect(names).toEqual(['getOrders2', 'getOrders', 'getOrders3'])
    expect(new Set(names).size).toBe(names.length)
  })

  it('覆写表命中时优先于派生结果,并标记来源', () => {
    const overrides = { 'GET /acc/me': 'getCurrentAccount' }
    const [endpoint] = deriveEndpointNames(
      [{ method: 'GET', path: '/acc/me' }, { method: 'GET', path: '/acc/register' }],
      overrides,
    )
    expect(endpoint.name).toBe('getCurrentAccount')
    expect(endpoint.baseName).toBe('getCurrentAccount')
    expect(endpoint.overridden).toBe(true)
    // 覆写表按大写方法 + 空格 + 契约路径匹配,与调用方传入的方法大小写无关
    expect(
      deriveEndpointNames([{ method: 'get', path: '/acc/me' }], overrides)[0].name,
    ).toBe('getCurrentAccount')
  })

  it('不同服务的同名端点各在自己的命名空间,不加后缀', () => {
    const names = namesOf([
      { method: 'GET', path: '/acc/me' },
      { method: 'GET', path: '/profile/me' },
      { method: 'GET', path: '/trade/orders' },
      { method: 'GET', path: '/delivery/orders' },
    ])
    // `acc.listMe` 与 `profile.listMe`、`trade.listOrders` 与 `delivery.listOrders` 互不影响
    expect(names).toEqual(['listMe', 'listMe', 'listOrders', 'listOrders'])
  })

  it('默认覆写表为空(语义不自然的少数才登记)', () => {
    expect(nameOverrides).toEqual({})
  })

  it('同一端点在同批登记里重复时直接失败', () => {
    expect(() =>
      deriveEndpointNames([
        { method: 'GET', path: '/acc/me' },
        { method: 'GET', path: '/acc/me' },
      ]),
    ).toThrow(/端点重复登记/)
  })

  it('动作词表是全集且无重复项', () => {
    expect(new Set(ACTION_SEGMENTS).size).toBe(ACTION_SEGMENTS.length)
    expect(ACTION_SEGMENTS).toContain('ship')
    expect(ACTION_SEGMENTS).toContain('confirm')
  })
})