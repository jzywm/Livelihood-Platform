/**
 * 红黑榜取数模块(openspec 变更 add-frontend-home-page · 任务 4.2 ·
 * spec Requirement「优质小店榜单透明展示」,数据源 CRED-14)。
 *
 * 口径说明(逐条对应依据,写在此处以免散落组件内):
 * - 口径 P-10(docs/联调口径/pending.md):网关当前只启用 `id: acc` 一条路由,
 *   `/api/v1/cred/**` 未放行,且 services/cred 尚无实现(无 src)——真实数据当前拿不到。
 *   按用户裁决「先实现功能,后端完成即可用」,本模块采用「契约真实路径已实现 +
 *   开发态走契约形状占位数据」:经 channel.ts 的 withDevMock 单点切换,后端与网关就绪后
 *   无需改页面结构即切到真实数据(design.md D3 的同一做法,4.4/4.6 已沿用)。
 * - 口径 P-14(同上):CRED-14 无「本周 / 时间段」筛选参数(仅 page/pageSize/type/
 *   listType/category),首页「本周榜单」文案与「本周暂无上榜」空态文案的联调口径待确认;
 *   本模块按「取服务端默认序第一页(小页量)」实现,文案待联调后与数据对齐。
 * - 非竞价(P-01):榜单按信用分与公示规则排序,无竞价位次、无付费上榜位;
 *   前端只按接口返回序渲染,不重排、不插入推广条目。
 * - 脱敏(R-03):`name` / `reason` 的脱敏由服务端完成(契约字段注释「脱敏公示」),
 *   前端原样展示、不做二次拼接或还原;契约无位置 / 距离字段,故本模块与卡片均无距离数据。
 *
 * 契约出处:docs/接口文档汇总.md CRED-14 小节(约 4463 行)——
 * `GET /cred/redblack`,query `page` / `pageSize` / `type`(ScoreSubjectType)/
 * `listType`(`RED` | `BLACK`)/ `category`;出参 `Envelope<RedBlackPage>`,
 * 条目字段逐字为 `subjectId` / `name` / `subjectType` / `score`(注意:分数段字段名是
 * `score`,不是 `creditScore`)/ `listType` / `reason` / `updatedAt`;
 * 分页字段 `list` / `total` / `page` / `pageSize`。
 *
 * 类型一律取生成物(packages/api-client/src/generated/cred.d.ts),不手写同形类型——
 * 契约漂移由 scripts/check-contract-drift.mjs 门禁兜底。
 */
import { cred as credApi } from '@minsheng/api-client'
import type { cred } from '@minsheng/api-client/src/generated'
import { withDevMock } from './channel'

/**
 * 契约生成物类型:CRED-14 出参条目 RedBlackItem。
 * 经 generated 聚合入口按服务命名空间取用(服务名用点号访问,bracket 访问服务名会 TS2709)。
 */
export type RedBlackItem = cred.components['schemas']['RedBlackItem']

/** 首页红榜取数条数:与 CIVIC-17 卡(4.4)同屏量级,取第一页小页量(口径 P-14「默认序第一页」) */
const RED_BLACK_PAGE_SIZE = 5

/**
 * 真实契约查询参数(任务 4.2 验证项「请求参数与契约一致」;任务 3.3 起随端点函数传入)。
 *
 * 逐字对齐 CRED-14 query 参数表:
 * - `page=1`(页码从 1 开始,默认 1)/ `pageSize=5`(上限 100,首页只取首屏量);
 * - `listType=RED`(首页展示红榜;`BLACK` 由后续黑榜视图按需切换);
 * - 不传 `type`(主体类型)与 `category`(品类):首页不做主体/品类筛选,
 *   省略即服务端不筛——MUST NOT 传契约未定义的参数(如「本周」时间窗,P-14 未定)。
 *
 * 导出该常量是为了让「请求参数与契约一致」成为可执行断言(RedBlackCard.test.tsx 直接
 * 断言本常量的键集合),而不是只能靠读代码核对;真实分支调端点函数时只从本常量取参数。
 */
export const RED_BLACK_QUERY = {
  page: 1,
  pageSize: RED_BLACK_PAGE_SIZE,
  listType: 'RED',
} as const

/**
 * 占位数据(5 条,任务交付口径 4~5 条):字段名逐字对齐 RedBlackItem schema,
 * 取值参考接口文档 CRED-14 成功示例(张*饭馆 · MERCHANT · 90 · RED · 放心供应商)。
 *
 * 覆盖设计(供语义色渲染与用例断言):
 * - 分数覆盖两档(四态设计说明 §4.1 + §9 裁决:≥85 绿 / 60~84 橙):92 / 88 / 86 与 84 / 81;
 * - `name` 一律带 `*` 脱敏占位(R-03,契约侧已脱敏,前端不再加工);
 * - `reason` 取契约语义示例(放心供应商 / 明厨亮灶 / 明码标价);
 * - `subjectType` 首期只取 `MERCHANT`(契约枚举 MERCHANT / PERSON / SUPPLIER);
 * - `updatedAt` 为 ISO 字符串,统一取「每日定时刷新」后的同一时刻,贴近快照形态;
 * - 数组顺序即服务端榜单序(分数降序),前端不重排(非竞价 P-01)。
 *
 * 与 CRED-14 定档的关系:接口文档 CRED-14 的上榜阈值为「≥85 红榜、<60 黑榜,每日定时刷新」。
 * **占位数据一律遵守该阈值**(红榜条目全部 ≥85),不为了让语义色出现橙档而在 RED 里塞 60~84 的
 * 条目——那会让 mock 与契约规则自相矛盾,后来者照抄即写错业务规则。语义色的其余档位
 * (60~84 橙 / <60 红)由测试的**注入数据**用例覆盖(`RedBlackCard.test.tsx` 注入用例)。
 */
export const RED_BLACK_MOCK: readonly RedBlackItem[] = [
  {
    subjectId: 'm_20260825001',
    name: '张*饭馆',
    subjectType: 'MERCHANT',
    score: 92,
    listType: 'RED',
    reason: '放心供应商',
    updatedAt: '2026-11-16T09:10:00Z',
  },
  {
    subjectId: 'm_20260825002',
    name: '陈*果业',
    subjectType: 'MERCHANT',
    score: 90,
    listType: 'RED',
    reason: '明厨亮灶',
    updatedAt: '2026-11-16T09:10:00Z',
  },
  {
    subjectId: 'm_20260825003',
    name: '刘*家电维修',
    subjectType: 'MERCHANT',
    score: 88,
    listType: 'RED',
    reason: '明码标价',
    updatedAt: '2026-11-16T09:10:00Z',
  },
  {
    subjectId: 'm_20260825004',
    name: '吴*家政',
    subjectType: 'MERCHANT',
    score: 86,
    listType: 'RED',
    reason: '放心供应商',
    updatedAt: '2026-11-16T09:10:00Z',
  },
  {
    subjectId: 'm_20260825005',
    name: '周*小吃',
    subjectType: 'MERCHANT',
    score: 85,
    listType: 'RED',
    reason: '明厨亮灶',
    updatedAt: '2026-11-16T09:10:00Z',
  },
]

/**
 * 真实分支:经端点函数 `cred.listRedblack` 调 CRED-14(唯一请求通道,页面不自行发请求)。
 *
 * 出参为 `Envelope<RedBlackPage>`,端点函数内 `request()` 已拆信封并返回 `data`;首页只取 `list`。
 * 生成物的 `list` 为可选(RedBlackPage 由 allOf 继承 PageResult 后覆写),缺省按空数组处理——
 * 「接口成功但无上榜」是空态,不是错误态(四态容器据空数组判空)。
 */
async function fetchFromContract(): Promise<RedBlackItem[]> {
  const data = await credApi.listRedblack(RED_BLACK_QUERY)
  return data.list ?? []
}

/** 占位分支:返回副本,保持与真实请求「每次独立返回一份」同语义,避免消费方改动污染常量 */
async function fetchFromMock(): Promise<RedBlackItem[]> {
  return [...RED_BLACK_MOCK]
}

/**
 * 缺省取数(注入层,withDevMock 单点切换):
 * - 开发态(`import.meta.env.DEV`):返回契约形状占位数据——「后端未实现时卡片仍照契约展示」;
 * - 生产构建:走真实契约请求 `/cred/redblack`,后端与网关就绪即可用。
 *
 * 两条路径都以 Promise 结果/失败表达,失败交 useApiQuery → DataStateBoundary 呈现错误态,
 * 不返回空数组冒充成功(channel.ts 的同口径要求)。
 */
const loadRedBlack = withDevMock(fetchFromContract, fetchFromMock)

/**
 * 取数入口(注入层):组件经 props 注入本函数的缺省值,测试可按态注入替身。
 * 后端交付后仅替换本函数内部实现,`RedBlackCard` 与页面结构不变(注入层单点切换)。
 */
export async function fetchRedBlackRanking(): Promise<RedBlackItem[]> {
  return loadRedBlack()
}