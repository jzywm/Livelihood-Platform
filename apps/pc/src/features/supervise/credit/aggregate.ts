/**
 * 信用总览的按页并发聚合(openspec 变更 add-supervise-pages · 任务 3.1 / 3.2;
 * spec「信用总览」Scenario「并发聚合不阻塞」与「分档语义一致」,design.md D2)。
 *
 * 职责边界:
 * - 只做「一串主体编号 → 每主体一条信用分结果」的并发编排:限并发 6(D2 给定),
 *   单条失败转成该条的 error 结果,成功条目原样保留服务端返回(D2「单条失败只让该行进入错误态」);
 * - 不取数(端点函数由 `data.ts` 注入)、不渲染、不判权限;
 * - 不参与分档:分档唯一来源是 `@minsheng/shared` 的 `getCreditTier`,
 *   本文件不出现任何分档阈值(任务 3.2 的硬约束)。
 *
 * 为什么不用「整页一个 Promise.all」:任一主体失败都会让整页 reject,违反 spec
 * Scenario「并发聚合不阻塞」;为什么不用「不分批全并发」:会瞬间放大 20 条 CRED-12 请求,
 * 与 design D2 的风险处置(限并发 6)不符。
 */
import type { cred } from '@minsheng/api-client/src/generated'

/** CRED-12 出参:单主体信用分与维度构成(契约 `CreditScoreResult`) */
export type SubjectScore = cred.components['schemas']['CreditScoreResult']

/** CRED-02 出参条目(主体清单一行) */
export type MerchantSubject = cred.components['schemas']['MerchantListItem']

/** CRED-02 出参分页结构(`PageResult` + `list`) */
export type MerchantSubjectPage = cred.components['schemas']['MerchantPage']

/**
 * 单条聚合结果:成功带 CRED-12 原始出参,失败带该条的错误。
 *
 * 用判别联合而不是「半份数据 + 可选错误」:调用方按 `status` 分支即可,
 * 不会在错误行上读到 undefined 的分数,也不会在成功行上误读 error。
 */
export type SubjectScoreOutcome =
  | { readonly subjectId: string; readonly status: 'success'; readonly score: SubjectScore }
  | { readonly subjectId: string; readonly status: 'error'; readonly error: Error }

/**
 * 并发上限:design.md D2「逐页取 20 个主体,按 6 并发调用 CRED-12」定值,不在此自拟。
 * 只作用于同一页的 CRED-12 聚合,不改变查询层 / 端点层的并发行为。
 */
export const SCORE_AGGREGATE_CONCURRENCY = 6

/** 任意 reject 值归一为 Error:ApiError 原样保留(消息 / traceId 仍可展示),其余包一层 */
const toError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error))

/**
 * 限并发 map:按 `items` 顺序返回结果,同一时刻最多 `limit` 个 `task` 挂起。
 *
 * 用固定数量的 worker 轮流取下一个下标(而不是 slice 分批)——
 * 任一请求先完成就立刻补位,所以 20 条时不会出现「最后一批凑不满却空等」。
 * `limit` 非有限值按「全部并发」处理;小于 1 按 1 处理;空数组直接返回空结果。
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return []

  const requested = Number.isFinite(limit) ? Math.floor(limit) : items.length
  const concurrency = Math.max(1, Math.min(requested, items.length))
  const results = new Array<R>(items.length)
  let nextIndex = 0

  const worker = async (): Promise<void> => {
    while (nextIndex < items.length) {
      const index = nextIndex
      nextIndex += 1
      results[index] = await task(items[index], index)
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  return results
}

/**
 * 按页聚合:输入本页主体编号(保持列表顺序),输出与输入一一对应的结果。
 *
 * 单条失败不改写其它条、不让整页 reject(D2 / spec Scenario「并发聚合不阻塞」):
 * 每条独立 try/catch,把 reject 与同步 throw 都收敛成该条的 error 结果。
 */
export async function aggregateScores(
  subjectIds: readonly string[],
  loadScore: (subjectId: string) => Promise<SubjectScore>,
  limit: number = SCORE_AGGREGATE_CONCURRENCY,
): Promise<readonly SubjectScoreOutcome[]> {
  return mapWithConcurrency(subjectIds, limit, async (subjectId) => {
    try {
      const score = await loadScore(subjectId)
      return { subjectId, status: 'success', score } as const
    } catch (error) {
      return { subjectId, status: 'error', error: toError(error) } as const
    }
  })
}