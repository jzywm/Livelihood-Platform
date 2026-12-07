/**
 * @minsheng/shared 统一出口:枚举与状态常量(status)、工具函数(utils)、鉴权模块(auth),
 * 以及纯函数层——金额(money)、时间(datetime)、脱敏函数族(mask)、业务码文案(errorCopy)、
 * 跳转安全(routing)、埋点清洗(telemetry)、本地存储(storage)。
 * 页面禁止绕过本包自建同名常量/同名实现,也禁止自读本地存储拼装鉴权(apps/docs/05 §3、§6、§7)。
 *
 * 导出约定:
 * - 一个关注点只有一处实现:脱敏在 utils(手机号/证件号)与 mask(其余高敏字段),
 *   跳转在 routing,业务码文案在 errorCopy;
 * - 不导出测试工厂:测试工厂在 packages/api-client/src/testing.ts,不进生产包。
 */
export * from './status'
export * from './utils'
export * from './auth'
export * from './money'
export * from './datetime'
export * from './mask'
export * from './errorCopy'
export * from './routing'
export * from './telemetry'
export * from './storage'
export * from './credit'
export * from './categories'
