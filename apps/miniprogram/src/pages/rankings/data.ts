/**
 * P-05 红黑榜取数(任务 2.5;R8:取数逻辑在本文件,`.vue` 只装配)。
 *
 * - 唯一请求出口是 `src/request` 的 `request()`(统一鉴权 / 信封拆解 / 错误归一),
 *   本页 MUST NOT 直接调用 `uni.request` / `wx.request`,也不自建第二套传输;
 * - 入参只经 `toRequestQuery()` 逐键构造,键集合 ⊆ 契约五参数(口径 P-14:无时间窗参数);
 * - 出参类型取契约生成物(经 `ApiData` 机械取用,与 `src/demo/contract.ts` 同一取法),
 *   不手写同形 DTO;条目只描述契约字段,队列人数 / 等待时长 / 降权分流标记契约没有
 *   (口径 P-19),因此不取、不渲染。
 */

import type { ApiData } from '@minsheng/api-client/src/internal'
import { request } from '../../request'
import { toRequestQuery } from './params'
import type { RankingsQuery } from './params'

/** 契约 `RedBlackPage`(PageResult + `list`,services/cred/docs/openapi.yaml:1159-1167) */
export type RedBlackPage = ApiData<'/cred/redblack', 'get'>

/** 契约 `RedBlackItem`(services/cred/docs/openapi.yaml:1127-1158) */
export type RedBlackItem = RedBlackPage['list'][number]

/** 取一页红黑榜;单测注入同签名替身即可断言最终下发的 query */
export type RankingsFetcher = (query: RankingsQuery) => Promise<RedBlackPage>

/** 生产取数:GET /cred/redblack,参数只有契约五键 */
export const fetchRedBlackPage: RankingsFetcher = (query) =>
  request<RedBlackPage>('/cred/redblack', { method: 'GET', query: toRequestQuery(query) })
