/**
 * 监管端跨页受限表达的统一出口(openspec 变更 add-supervise-pages · 任务 5.1)。
 *
 * 四页(R-02 / R-04 / R-11 / R-22)共用同一套判定与展示,不做第二份实现:
 * - `restricted.ts`:判定(`isRestricted`)、描述(`describeRestriction` / `describeRestrictionState`);
 * - `RestrictedNotice.tsx`:区域 / 行级受限表达(固定文案 + 原因 + 可选 traceId)。
 */
export * from './restricted'
export * from './RestrictedNotice'