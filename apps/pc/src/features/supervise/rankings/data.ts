/**
 * 监管端红黑榜取数的受限信息桥接(openspec 变更 add-supervise-pages · 任务 5.1)。
 *
 * 为什么需要本文件:
 * - 榜单取数复用消费者端的 `features/rankings/data/redblack.ts` 的 `useRedblackList`(它自持
 *   查询键与筛选归一),不在监管端复制一份取数逻辑;
 * - 但查询层的返回是 `RequestState`,其 `forbidden` 分支只保留 `message`,`traceId` 留在原始
 *   `ApiError` 上;而 `useRedblackList` 不暴露 error。本桥接层用**同一个查询键**从缓存里取回
 *   该次请求的原始错误,供列表区域渲染带 traceId 的受限表达;
 * - `features/rankings/**` 不在本组写域,故本文件只做只读复用与缓存读取,不修改既有实现。
 *
 * 约束:不改 `apps/pc/src/query/**`、不新造请求、不改查询键;品类归一与 `useRedblackList`
 * 内部口径一致(trim 后空串视为「不筛」),否则读回的不是同一条缓存。
 */
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys, withQueryParams } from '../../../query'
import type { UseApiPagedQueryResult } from '../../../query'
import { useRedblackList } from '../../rankings/data/redblack'
import type { RedBlackPage, RedblackListParams } from '../../rankings/data/redblack'

/** 品类归一:与 `features/rankings/data/redblack.ts` 的 `normalizeCategory` 同一口径 */
const normalizeCategory = (category: string | undefined): string | undefined => {
  if (category === undefined) return undefined
  const trimmed = category.trim()
  return trimmed === '' ? undefined : trimmed
}

/** 监管端榜单查询结果:在原分页结果上补一份原始拒绝错误(仅 forbidden 态有值) */
export interface SuperviseRedblackResult extends UseApiPagedQueryResult<RedBlackPage> {
  readonly restrictedError?: unknown
}

/**
 * 监管端榜单查询:取数仍然交给消费者端同一个 hook,只额外读回 forbidden 的原始错误。
 * `page` / `pageSize` 以 hook 返回值为准(归一后),保证与查询层构造的键逐字一致。
 */
export function useSuperviseRedblackList(params: RedblackListParams): SuperviseRedblackResult {
  const result = useRedblackList(params)
  const client = useQueryClient()

  const listError =
    result.state.status === 'forbidden'
      ? client.getQueryState(
          withQueryParams(queryKeys.cred.listRedblack, {
            page: result.page,
            pageSize: result.pageSize,
            type: params.type,
            listType: params.listType,
            category: normalizeCategory(params.category),
          }),
        )?.error
      : undefined

  return { ...result, ...(listError === undefined ? {} : { restrictedError: listError }) }
}