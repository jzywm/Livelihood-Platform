/**
 * 信用总览的列表与行级取数状态(openspec 变更 add-supervise-pages · 任务 3.1 / 3.2;
 * spec「信用总览」Scenario「并发聚合不阻塞」「分档语义一致」,design.md D2)。
 *
 * 分工:
 * - 取数只经 `./data.ts` 的 `useAggregatedScores`(限并发 6、单条降级已在 aggregate.ts 完成);
 * - 分档与语义色只经 `@minsheng/ui` 的 `CreditScore`:它内部用 `@minsheng/shared` 的
 *   `getCreditTier` 派生档位、用 `CREDIT_TIER_TONE` / `creditToneColor` 取语义色,
 *   本文件因此**不出现任何分档阈值**,也不自写第二套徽标样式(任务 3.2);
 * - 行级失败只落在该行的单元格里(错误态),其余行照常渲染(D2);
 *   数据分级受限(`forbidden`)在本文件呈现为行级 `RestrictedNotice`(任务 5.1)。
 *
 * 类型一律取契约生成物,不手写同形 DTO。
 */
import { useMemo } from 'react'
import type { CSSProperties } from 'react'
import { ApiError } from '@minsheng/api-client'
import { CreditScore, Table, designTokens } from '@minsheng/ui'
import type { CreditScoreDimension, TableColumn } from '@minsheng/ui'
import { RestrictedNotice, describeRestriction, isRestricted } from '../shared'
import { useAggregatedScores } from './data'
import type { CreditLoaders } from './data'
import type {
  MerchantSubject,
  MerchantSubjectPage,
  SubjectScore,
  SubjectScoreOutcome,
} from './aggregate'

/** 一行:主体清单条目 + 该主体的聚合结果(undefined = 本条还在取数) */
export interface CreditRow {
  readonly subject: MerchantSubject
  readonly outcome: SubjectScoreOutcome | undefined
}

/** 主体单元格:名称主行 + 主体编号副行(编号用于核对,原样透传不加工) */
const SUBJECT_ID_STYLE: CSSProperties = {
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
}

/** 行级状态标识:加载 / 成功 / 失败都挂在本单元格上,断言按主体编号取同一节点 */
const rowTestId = (subjectId: string): string => `supervise-credit-score-${subjectId}`

/** 契约维度 → `CreditScore` 的展示槽位:只搬运 name / weight / score,不解释语义、不合计 */
function dimensionsOf(dims: readonly SubjectScore['dims'][number][]): CreditScoreDimension[] {
  return dims.map((dim, index) => ({
    key: `${dim.name}-${index}`,
    label: dim.name,
    // 权重按契约原始取值(0-1)展示;契约未给权重时只呈现分数,不补默认值
    value: dim.weight === undefined ? `${dim.score}` : `${dim.score}（权重 ${dim.weight}）`,
  }))
}

/** 主体列:清单已返回的字段原样展示,不二次脱敏、不拼装 */
function SubjectCell({ subject }: { readonly subject: MerchantSubject }) {
  return (
    <div>
      <div>{subject.name}</div>
      <div data-testid={`supervise-credit-subject-${subject.merchantId}`} style={SUBJECT_ID_STYLE}>
        {subject.merchantId}
      </div>
    </div>
  )
}

/**
 * 信用分单元格:行级三态 + 受限表达。
 *
 * - 加载:本行还在等 CRED-12,只占本格,不阻塞其它行;
 * - 受限(数据分级不可见):该行呈现 `RestrictedNotice`(原因 + traceId),行状态为
 *   `restricted` 而不是 `error`;其余行照常渲染,列表区域仍为 success(任务 5.1);
 * - 失败:给出服务端原因(与容器错误态同口径,有 traceId 就带上),MUST NOT 让整页变错误态;
 * - 成功:分数 + 维度构成交给 `CreditScore`,分档 / 语义色全部由统一映射派生。
 */
function ScoreCell({ row }: { readonly row: CreditRow }) {
  const { subject, outcome } = row
  const testId = rowTestId(subject.merchantId)

  if (outcome === undefined) {
    return (
      <span data-testid={testId} data-state="loading">
        信用分加载中
      </span>
    )
  }

  // 受限唯一判据 = ApiError.kind === 'forbidden'(Ruling 1);其余错误仍走既有错误态
  if (outcome.status === 'error' && isRestricted(outcome.error)) {
    return (
      <div data-testid={testId} data-state="restricted">
        <RestrictedNotice
          subject={subject.name}
          restriction={describeRestriction(outcome.error)}
        />
      </div>
    )
  }

  if (outcome.status === 'error') {
    return (
      <div data-testid={testId} data-state="error" role="alert">
        <p>信用分加载失败：{outcome.error.message}</p>
        {outcome.error instanceof ApiError && outcome.error.traceId !== undefined ? (
          <p>链路追踪：{outcome.error.traceId}</p>
        ) : null}
      </div>
    )
  }

  return (
    <div data-testid={testId} data-state="success">
      <CreditScore score={outcome.score.score} dimensions={dimensionsOf(outcome.score.dims)} />
    </div>
  )
}

/** 列定义:主体 + 信用分与维度构成(列定义留在特征目录,页面不拼表结构) */
const COLUMNS: TableColumn<CreditRow>[] = [
  {
    title: '主体',
    key: 'subject',
    render: (_value, row) => <SubjectCell subject={row.subject} />,
  },
  {
    title: '信用分与维度构成',
    key: 'score',
    render: (_value, row) => <ScoreCell row={row} />,
  },
]

export interface CreditScoresTableProps {
  /** 本页主体(CRED-02 已取回) */
  readonly page: MerchantSubjectPage
  /** 单主体取数注入(生产路径缺省走 CRED-12) */
  readonly loadScore?: CreditLoaders['loadScore']
}

/**
 * 本页信用分表:主体清单先渲染,分数按 6 并发补进各自单元格(D2)。
 *
 * 为什么表先出、分数后补:主体清单一条请求即可,分数是 20 条聚合;先出表能让读者立刻
 * 看到「本页有哪些主体」,单条分数慢或失败都不影响其它行(spec Scenario「并发聚合不阻塞」)。
 */
export function CreditScoresTable({ page, loadScore }: CreditScoresTableProps) {
  // 本页主体:先按页固定下来,后面的聚合与行模型都以这一份顺序为准
  const subjects = useMemo<readonly MerchantSubject[]>(() => page.list ?? [], [page.list])
  const subjectIds = useMemo(
    () => subjects.map((subject) => subject.merchantId),
    [subjects],
  )
  const scores = useAggregatedScores({ subjectIds, loadScore })

  const outcomeById = useMemo(
    () => new Map((scores.data ?? []).map((outcome) => [outcome.subjectId, outcome])),
    [scores.data],
  )

  // 聚合查询本身按设计不会 reject(每条独立 try/catch);这里仍兜底:万一整个查询失败,
  // 每行落同一个错误原因,而不是让所有行永远停在「加载中」。
  const queryError = scores.state.status === 'error' ? scores.state.error : undefined

  const rows = useMemo<CreditRow[]>(
    () =>
      subjects.map((subject) => ({
        subject,
        outcome:
          outcomeById.get(subject.merchantId) ??
          (queryError === undefined
            ? undefined
            : { subjectId: subject.merchantId, status: 'error', error: queryError }),
      })),
    [subjects, outcomeById, queryError],
  )

  return (
    <Table<CreditRow>
      rowKey={(row) => row.subject.merchantId}
      columns={COLUMNS}
      dataSource={rows}
      pagination={false}
    />
  )
}

export default CreditScoresTable