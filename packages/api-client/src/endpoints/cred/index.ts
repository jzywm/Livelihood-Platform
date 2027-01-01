/**
 * cred(信用 / 证照档案)服务端点函数 —— openspec/changes/add-frontend-api-layer 任务 3.4。
 *
 * 契约:`services/cred/docs/openapi.yaml` 的 14 个 operation,一个 operation 对应一个具名导出函数。
 * 函数名由 `src/internal/naming.ts` 的派生器(`deriveEndpointName` / `deriveEndpointNames`)机械
 * 得到,本文件不另起命名规则、不改 `nameOverrides`(design.md D3);派生结果与契约的语义出入
 * 只登记在任务书的 NEEDS 里,不在本文件里造特例。
 *
 * 每个端点函数都遵守本变更的调用契约(spec「接口端点模块的组织与调用契约」):
 * - 一律经 `request()` 发请求(唯一数据访问层),不自带传输、重试或错误处理;
 * - 入参出参类型全部取自生成物:`ApiData<'路径', '方法'>` / `ApiBody<'路径', '方法'>`,
 *   `query` 的类型也取 `cred.paths[...]['get']['parameters']['query']`,不手写同形类型;
 * - 路径参数手工拼进 URL(契约路径里的 `{merchantId}` 只是类型键);
 * - GET 走 `query`,写操作(POST / PUT)走 `body`;写操作同时支持透传 `idempotencyKey`
 *   (资金/重复提交敏感场景由意图层给键,传输层只透传,不重新生成)。
 *
 * 派生名备注(契约语义 vs 派生名,详见任务书 NEEDS):
 * - `getMerchants` / `updateMerchants` 实为「单个商户(一店一档)」的查询与维护,
 *   路径含动态段但资源段是复数,派生器按资源段命名,故带 s;
 * - `createPersons` / `getPersons` 同理(单个人员档案);
 * - `listScoreMine` 是「我的信用分」单项查询,因路径无动态段而按集合派生。
 * 以上均属派生器规则的可接受结果,未登记 `nameOverrides`。
 */

import type { cred } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { cred } from '@minsheng/api-client'`,再取 `cred.components` / `cred.paths`,
 * 不再深导入 `src/generated/cred`。
 */
export type * from '../../generated/cred'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 cred 已含在其中) */
export type ContractPaths = cred.paths

/** 找好店列表的查询参数(取自生成物,含 page / pageSize / category / keyword / minScore) */
type MerchantListQuery = NonNullable<cred.paths['/cred/merchants']['get']['parameters']['query']>

/** 监管全量档案核验列表的查询参数(取自生成物) */
type MerchantAuditListQuery = NonNullable<
  cred.paths['/cred/merchants/audit']['get']['parameters']['query']
>

/** 红黑榜的查询参数(取自生成物) */
type RedBlackListQuery = NonNullable<cred.paths['/cred/redblack']['get']['parameters']['query']>

/**
 * 商户入驻与证照核验建档【M1 · A-01】:POST /cred/merchant。
 *
 * 实名未完成 → 3001、证照核验不通过 → 3003(退回补传),均由 `request()` 统一抛 `ApiError`,
 * 本函数不判码。`idempotencyKey` 由意图层给出,避免重复受理产生两条入驻记录。
 */
export const createMerchant = (
  body: ApiBody<'/cred/merchant', 'post'>,
  idempotencyKey?: string,
): Promise<ApiData<'/cred/merchant', 'post'>> =>
  request<ApiData<'/cred/merchant', 'post'>>('/cred/merchant', {
    method: 'POST',
    body,
    idempotencyKey,
  })

/**
 * 找好店列表【M1 · A-02】:GET /cred/merchants。
 *
 * 分页 + 品类/关键词/信用分下限筛选;列表项含在售商品卡片与脱敏信用分(公开可查,无需登录态判定)。
 */
export const listMerchants = (
  query: MerchantListQuery = {},
): Promise<ApiData<'/cred/merchants', 'get'>> =>
  request<ApiData<'/cred/merchants', 'get'>>('/cred/merchants', { method: 'GET', query })

/**
 * 监管全量档案核验列表【M1 · A-02】:GET /cred/merchants/audit。
 *
 * 需监管角色(2002 由后端拦截);支持行业 / 证照状态 / 关键词筛选与分页。
 */
export const listMerchantsAudit = (
  query: MerchantAuditListQuery = {},
): Promise<ApiData<'/cred/merchants/audit', 'get'>> =>
  request<ApiData<'/cred/merchants/audit', 'get'>>('/cred/merchants/audit', {
    method: 'GET',
    query,
  })

/** 证照核验动作(监管 R-03):POST /cred/merchants/{merchantId}/review。 */
export const reviewMerchants = (
  merchantId: string,
  body: ApiBody<'/cred/merchants/{merchantId}/review', 'post'>,
  idempotencyKey?: string,
): Promise<ApiData<'/cred/merchants/{merchantId}/review', 'post'>> =>
  request<ApiData<'/cred/merchants/{merchantId}/review', 'post'>>(
    `/cred/merchants/${merchantId}/review`,
    { method: 'POST', body, idempotencyKey },
  )

/**
 * 一店一档档案公开页【M1 · A-02】:GET /cred/merchants/{merchantId}。
 *
 * 聚合证照 / 处罚 / 抽检 / 投诉率 / 好评率 / 信用分 / 价目表 / 禁入承诺(archive + priceList +
 * commitment + ageGate);溯源与后厨入口由前端按标识自行拼接路由,本接口只回数据。
 */
export const getMerchants = (
  merchantId: string,
): Promise<ApiData<'/cred/merchants/{merchantId}', 'get'>> =>
  request<ApiData<'/cred/merchants/{merchantId}', 'get'>>(`/cred/merchants/${merchantId}`, {
    method: 'GET',
  })

/**
 * 商户档案维护【M1 · A-03】:PUT /cred/merchants/{merchantId}。
 *
 * 仅商户本人可改(2002)、商户未入驻 → 3005;更新后异常标记自动销警并同步监管端预警。
 */
export const updateMerchants = (
  merchantId: string,
  body: ApiBody<'/cred/merchants/{merchantId}', 'put'>,
  idempotencyKey?: string,
): Promise<ApiData<'/cred/merchants/{merchantId}', 'put'>> =>
  request<ApiData<'/cred/merchants/{merchantId}', 'put'>>(`/cred/merchants/${merchantId}`, {
    method: 'PUT',
    body,
    idempotencyKey,
  })

/**
 * 价目表查询(含更新历史)【M1 · A-04】:GET /cred/merchants/{merchantId}/price。
 *
 * 平台只做公示载体、不代定价(R-07);返回当前价目表与 `history` 版本留痕。
 */
export const getMerchantsPrice = (
  merchantId: string,
): Promise<ApiData<'/cred/merchants/{merchantId}/price', 'get'>> =>
  request<ApiData<'/cred/merchants/{merchantId}/price', 'get'>>(
    `/cred/merchants/${merchantId}/price`,
    { method: 'GET' },
  )

/**
 * 价目表维护(版本留痕)【M1 · A-04】:PUT /cred/merchants/{merchantId}/price。
 *
 * 版本号乐观锁:不匹配 → 3007,商户未入驻 → 3005;请求体里的 `version` 是并发控制的依据,
 * 不要在此处重试或改写。
 */
export const updateMerchantsPrice = (
  merchantId: string,
  body: ApiBody<'/cred/merchants/{merchantId}/price', 'put'>,
  idempotencyKey?: string,
): Promise<ApiData<'/cred/merchants/{merchantId}/price', 'put'>> =>
  request<ApiData<'/cred/merchants/{merchantId}/price', 'put'>>(
    `/cred/merchants/${merchantId}/price`,
    { method: 'PUT', body, idempotencyKey },
  )

/**
 * 未成年人禁入承诺标注【M1 · A-05】:PUT /cred/merchants/{merchantId}/commitment。
 *
 * 标注后挂载一店一档脱敏可见;撤销承诺留痕并记录原因(请求体的 `reason`),非该类目 → 3007。
 */
export const updateMerchantsCommitment = (
  merchantId: string,
  body: ApiBody<'/cred/merchants/{merchantId}/commitment', 'put'>,
  idempotencyKey?: string,
): Promise<ApiData<'/cred/merchants/{merchantId}/commitment', 'put'>> =>
  request<ApiData<'/cred/merchants/{merchantId}/commitment', 'put'>>(
    `/cred/merchants/${merchantId}/commitment`,
    { method: 'PUT', body, idempotencyKey },
  )

/**
 * 未成年人禁购标记【M2 · A-09】:PUT /cred/merchants/{merchantId}/age-gate。
 *
 * 商品/店铺打「禁未成年」标记,购买链路(M2 TRADE)下单时校验买家实名年龄;
 * 仅商户本人/监管可改(2002),商户未入驻 → 3005。
 */
export const updateMerchantsAgeGate = (
  merchantId: string,
  body: ApiBody<'/cred/merchants/{merchantId}/age-gate', 'put'>,
  idempotencyKey?: string,
): Promise<ApiData<'/cred/merchants/{merchantId}/age-gate', 'put'>> =>
  request<ApiData<'/cred/merchants/{merchantId}/age-gate', 'put'>>(
    `/cred/merchants/${merchantId}/age-gate`,
    { method: 'PUT', body, idempotencyKey },
  )

/**
 * 一人一档建档(健康证/技能证核验)【M1 · A-06】:POST /cred/persons。
 *
 * 实名未完成 → 3001、证照核验不通过 → 3003、年龄 <16 → 3010;证件号/照片不在请求入参(R-02)。
 */
export const createPersons = (
  body: ApiBody<'/cred/persons', 'post'>,
  idempotencyKey?: string,
): Promise<ApiData<'/cred/persons', 'post'>> =>
  request<ApiData<'/cred/persons', 'post'>>('/cred/persons', {
    method: 'POST',
    body,
    idempotencyKey,
  })

/**
 * 人员档案查询【M1 · A-06】:GET /cred/persons/{personId}。
 *
 * 健康证 / 技能证状态 + 雇佣履历 + 信用分;仅本人 / 授权雇主可见(2002 由后端拦截)。
 */
export const getPersons = (personId: string): Promise<ApiData<'/cred/persons/{personId}', 'get'>> =>
  request<ApiData<'/cred/persons/{personId}', 'get'>>(`/cred/persons/${personId}`, {
    method: 'GET',
  })

/**
 * 信用分构成查询【M1 · A-07】:GET /cred/scores/{subjectId}。
 *
 * 商户 / 人员 / 供应商的分数与维度构成;对象不存在 → 3006。供应商信用分由 TRACE 回写(SSOT)。
 */
export const getScores = (subjectId: string): Promise<ApiData<'/cred/scores/{subjectId}', 'get'>> =>
  request<ApiData<'/cred/scores/{subjectId}', 'get'>>(`/cred/scores/${subjectId}`, {
    method: 'GET',
  })

/**
 * 我的信用分(构成 + 扣分明细)【M1 · A-07】:GET /cred/score/mine。
 *
 * 按登录主体自动定位,无需传参;扣分明细可申诉(申诉复用 TICKET D-03)。
 */
export const listScoreMine = (): Promise<ApiData<'/cred/score/mine', 'get'>> =>
  request<ApiData<'/cred/score/mine', 'get'>>('/cred/score/mine', { method: 'GET' })

/**
 * 红黑榜公示(脱敏)【M1 · A-07】:GET /cred/redblack。
 *
 * 分类榜单并列展示、分页;支持主体类型 / 红榜黑榜 / 品类筛选。上榜阈值由后端每日定时刷新,
 * 前端不参与判定。
 */
export const listRedblack = (
  query: RedBlackListQuery = {},
): Promise<ApiData<'/cred/redblack', 'get'>> =>
  request<ApiData<'/cred/redblack', 'get'>>('/cred/redblack', { method: 'GET', query })
