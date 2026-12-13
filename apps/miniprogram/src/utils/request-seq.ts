/**
 * 列表并发公约:单调递增 `requestSeq`(design D4,任务 1.3)。
 *
 * 找好店、红黑榜、我的订单、钱包流水四个列表共用同一写法,每份列表各持一个实例:
 *
 * ```ts
 * const guard = createRequestSeq()
 *
 * const load = async (): Promise<void> => {
 *   // 每次请求(重载 / 加载更多 / 重试)都换新号,此前在途的请求一并失效
 *   const token = guard.next()
 *   try {
 *     const page = await fetchPage(query)
 *     // 旧响应到达:不写 items、不写 page、不写 error,整份丢弃
 *     if (!guard.isCurrent(token)) return
 *     items.value = page.list
 *     currentPage.value = page.page
 *   } catch (error) {
 *     if (!guard.isCurrent(token)) return
 *     // 增量失败只写就地错误,不改整页状态(design D5)
 *     loadMoreError.value = describeRequestError(error).message
 *   }
 * }
 * ```
 *
 * 为什么不用 abort:`uni.request` 的 abort 在 H5 与小程序两端行为不完全一致;为什么不按参数
 * 比对:同一筛选的重复请求乱序时参数分不出先后(design D4 备选)。序号是纯内存计数,不依赖
 * 任何端能力。
 *
 * 约束:序号必须是每份列表私有的闭包状态,不得放模块级变量 —— 两个列表共用一个计数器会让
 * 一边的 `next()` 把另一边的在途响应误判成过期。
 */

/** 一份列表的序号守卫,由 `createRequestSeq()` 产生 */
export interface RequestSeq {
  /** 取下一个序号(从 1 起严格递增),并使此前发出的所有序号失效 */
  next(): number
  /** 该序号是否仍是最近一次 `next()` 的返回值;为 false 即表示整份响应应被丢弃 */
  isCurrent(seq: number): boolean
}

/**
 * 创建一个独立的序号守卫。
 *
 * - `next()` 从 1 起严格递增,每次调用都让此前所有值失效;
 * - `isCurrent(seq)` 只在 `seq` 等于最近一次 `next()` 的返回值时为 true;还没调用过
 *   `next()` 时没有任何「当前请求」,0 / NaN / 任何值都不算当前。
 */
export function createRequestSeq(): { next(): number; isCurrent(seq: number): boolean } {
  let current = 0
  return {
    next(): number {
      current += 1
      return current
    },
    isCurrent(seq: number): boolean {
      return current > 0 && seq === current
    },
  }
}

/**
 * 「过期即丢弃」的写入助手:`token` 仍是当前序号时才执行 `apply`,否则整份跳过并返回
 * `undefined`。页面用它把「不写 items / 不写 page / 不写 error」的三处判断收成一处,免得漏判。
 */
export function applyIfCurrent<T>(guard: RequestSeq, token: number, apply: () => T): T | undefined {
  if (!guard.isCurrent(token)) return undefined
  return apply()
}
