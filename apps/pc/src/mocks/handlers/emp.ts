/**
 * emp(用工)联调 handler —— 服务无后端实现,按契约返结构合法响应(任务 5.2)。
 *
 * 覆盖:`services/emp/docs/openapi.yaml` 的全部查询端点
 * (用工关系 / 考勤记录 / 互评 / 劳务信用 / 附近岗位)。
 */
import { http } from 'msw'
import type { emp } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockData } from '../types'

type Paths = emp.ContractPaths
type EmploymentPage = MockData<Paths, '/emp/employments', 'get'>
type AttendanceQueryResult = MockData<Paths, '/emp/attendance', 'get'>
type ReviewPage = MockData<Paths, '/emp/reviews', 'get'>
type LaborCreditResult = MockData<Paths, '/emp/labor-credit/{subjectId}', 'get'>
type LaborCreditMine = MockData<Paths, '/emp/labor-credit/mine', 'get'>
type JobPage = MockData<Paths, '/emp/jobs', 'get'>

type EmploymentItem = NonNullable<EmploymentPage['list']>[number]
type AttendanceRecordItem = NonNullable<AttendanceQueryResult['list']>[number]
type ReviewItem = NonNullable<ReviewPage['list']>[number]
type JobItem = NonNullable<JobPage['list']>[number]

const employments: EmploymentItem[] = [
  {
    employmentId: 'emp_20260801001',
    employeeName: '李*华',
    position: '田间管理',
    status: 'ACTIVE',
    monthHours: 168,
    todayClock: 'CLOCKED_IN',
    startDate: '2025-03-01',
  },
  {
    employmentId: 'emp_20260801002',
    employeeName: '赵*强',
    position: '采摘工',
    status: 'ENDED',
    monthHours: 96,
    todayClock: 'NONE',
    startDate: '2025-06-01',
  },
]

const attendanceRecords: AttendanceRecordItem[] = [
  {
    attendanceId: 'att_20260115001',
    date: '2026-01-15',
    clockInAt: '2026-01-15T00:05:00Z',
    clockOutAt: '2026-01-15T08:30:00Z',
    hours: 8.5,
  },
  {
    attendanceId: 'att_20260114001',
    date: '2026-01-14',
    clockInAt: '2026-01-14T00:10:00Z',
    clockOutAt: '2026-01-14T08:10:00Z',
    hours: 8,
  },
]

const reviews: ReviewItem[] = [
  {
    reviewId: 'rev_20260115001',
    employmentId: 'emp_20260801001',
    counterpartName: '张*农资',
    fromRole: 'WORKER',
    score: 5,
    comment: '按时结算,管理规范',
    status: 'COMPLETED',
    createdAt: '2026-01-15T09:00:00Z',
  },
  {
    reviewId: 'rev_20260115002',
    employmentId: 'emp_20260801001',
    counterpartName: '李*华',
    fromRole: 'EMPLOYER',
    score: 4,
    status: 'PENDING',
    createdAt: '2026-01-15T09:10:00Z',
  },
]

const laborCredit: LaborCreditResult = {
  subjectId: 'emp_20260801001',
  subjectType: 'WORKER',
  score: 86,
  dims: [
    { name: '出勤', weight: 0.4, score: 90 },
    { name: '互评', weight: 0.4, score: 84 },
    { name: '纠纷', weight: 0.2, score: 80 },
  ],
  updatedAt: '2026-01-15T00:00:00Z',
}

const jobs: JobItem[] = [
  {
    jobId: 'job_20260115001',
    title: '果园采摘(日结)',
    industry: '农业',
    city: '宁波',
    wage: '200 元/天',
    requirements: '身体健康,可连续工作 5 天',
    merchantName: '王*果园',
    postedAt: '2026-01-15T01:00:00Z',
  },
]

export const empHandlers = [
  http.get(apiPattern('/emp/employments'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: EmploymentPage = paginate(employments, request)
    return ok(page)
  }),

  http.get(apiPattern('/emp/attendance'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    // 契约在 PageResult 之上追加当月工时汇总,故不能直接复用 paginate 的返回类型
    const page: AttendanceQueryResult = { ...paginate(attendanceRecords, request), monthHours: 168 }
    return ok(page)
  }),

  http.get(apiPattern('/emp/reviews'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: ReviewPage = paginate(reviews, request)
    return ok(page)
  }),

  http.get(apiPattern('/emp/labor-credit/mine'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const mine: LaborCreditMine = laborCredit
    return ok(mine)
  }),

  http.get(apiPattern('/emp/labor-credit/:subjectId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { subjectId } = params
    if (subjectId !== laborCredit.subjectId) {
      return fail(3006, `劳务信用档案不存在:${String(subjectId)}`)
    }
    return ok(laborCredit)
  }),

  http.get(apiPattern('/emp/jobs'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: JobPage = paginate(jobs, request)
    return ok(page)
  }),
]