import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiBody } from '../../internal/api-types'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import * as civic from './index'

/**
 * civic 端点模块的表驱动用例(openspec/changes/add-frontend-api-layer 任务 3.3)。
 *
 * 每个导出函数至少一条用例,断言三件事:
 * 1. 契约路径 → 真实请求地址(查询参数拼查询串、路径参数替换掉 `{param}`);
 * 2. HTTP 方法与契约一致;
 * 3. 返回值是 `request()` 已解包的业务 data(信封不再出现在调用方),写操作把
 *    `Idempotency-Key` 透传到请求头。
 *
 * 传输层用 `setTransportAdapter` 注入内存适配器(与 request.test.ts 同一注入点),
 * 不桩 `globalThis.fetch`,也不在端点模块里留任何测试期分支。
 */

interface RecordedCall {
  readonly url: string
  readonly method?: string
  readonly headers: Record<string, unknown>
  readonly data?: string
}

interface AdapterResult {
  readonly status: number
  readonly data: unknown
}

let calls: RecordedCall[] = []
let respond: (call: RecordedCall) => AdapterResult = () => ok(null)

const testAdapter = async (config: TransportAdapterConfig): Promise<AdapterResult> => {
  const call: RecordedCall = {
    url: config.url,
    method: config.method,
    headers: config.headers as unknown as Record<string, unknown>,
    data: config.data,
  }
  calls.push(call)
  return respond(call)
}

/** 成功信封(axios 路径会把信封交给 request() 的 unwrap,故这里给结构化对象即可) */
const ok = (data: unknown): AdapterResult => ({
  status: 200,
  data: { code: API_CODE_SUCCESS, message: 'ok', data },
})

/** 头名大小写不敏感读取(axios 会把头规范化) */
const headerOf = (name: string): string | undefined => {
  const call: RecordedCall | undefined = calls[calls.length - 1]
  if (call === undefined) return undefined
  const key = Object.keys(call.headers).find((item) => item.toLowerCase() === name.toLowerCase())
  return key === undefined ? undefined : String(call.headers[key])
}

// ── 请求体:类型直接标注成生成物里的 requestBody 类型,顺带校验端点入参类型接得对 ──
const suggestionRequestBody: ApiBody<'/civic/suggestion', 'post'> = {
  category: 'market',
  title: 'add fair scales',
  content: 'please add fair scales to every stall',
  anonymous: true,
}

const suggestionReplyRequestBody: ApiBody<'/civic/suggestions/{suggestionId}/reply', 'post'> = {
  verdict: 'ADOPTED',
  reason: 'fair scales installed',
}

type SuggestionDispatchBody = ApiBody<'/civic/suggestions/{suggestionId}/dispatch', 'post'>

const suggestionDispatchRequestBody: SuggestionDispatchBody = {
  department: 'market bureau',
  note: 'market fair scales, assigned to market bureau',
}

const projectPublishRequestBody: ApiBody<'/civic/projects', 'post'> = {
  name: 'pocket park phase 2',
  dept: 'housing bureau',
  budget: '1200.00',
  periodFrom: '2026-04-01',
  periodTo: '2026-12-31',
  plan: 'three phases: site leveling, greening, facilities',
}

const projectProgressRequestBody: ApiBody<'/civic/projects/{projectId}/progress', 'put'> = {
  progress: 'site leveling finished 80%',
  progressPercent: 80,
}

const projectCommentRequestBody: ApiBody<'/civic/projects/{projectId}/comment', 'post'> = {
  content: 'please add a kids activity area',
}

const projectCommentReplyRequestBody: ApiBody<
  '/civic/projects/{projectId}/comments/{commentId}/reply',
  'post'
> = {
  content: 'kids activity area is included in phase 2',
}

const forumPostRequestBody: ApiBody<'/civic/forum/post', 'post'> = {
  circle: 'catering',
  title: 'kitchen self-check experience',
  content: 'sharing our self-check checklist',
}

const forumReplyRequestBody: ApiBody<'/civic/forum/posts/{postId}/reply', 'post'> = {
  content: 'thanks for sharing, learned a lot',
}

const shopReviewRequestBody: ApiBody<'/civic/shops/{merchantId}/reviews', 'post'> = {
  rating: 5,
  content: 'fresh ingredients and honest prices',
}

const merchantPostRequestBody: ApiBody<'/civic/posts', 'post'> = {
  merchantId: 'm_1',
  type: 'IMAGE',
  content: 'new rice arrived, 20% off this week',
  mediaKeys: ['oss://posts/1.jpg'],
}

interface EndpointCase {
  readonly label: string
  readonly method: 'GET' | 'POST' | 'PUT'
  readonly url: string
  /** 适配器返回的 data,同时也是断言「已解包」的期望值 */
  readonly response: unknown
  readonly invoke: () => Promise<unknown>
  /** 期望的请求体(JSON 反序列化后);读操作为 undefined */
  readonly body?: unknown
  /** 期望透传的幂等键;读操作为 undefined */
  readonly idempotencyKey?: string
}

const CASES: readonly EndpointCase[] = [
  // ── 群众建议 G-02 ──
  {
    label: 'listSuggestion:GET 集合,查询参数拼进 URL',
    method: 'GET',
    url: '/civic/suggestion?page=1&pageSize=20&category=market&status=ADOPTED&keyword=scale',
    response: { list: [], total: 0, page: 1, pageSize: 20 },
    invoke: () =>
      civic.listSuggestion({
        page: 1,
        pageSize: 20,
        category: 'market',
        status: 'ADOPTED',
        keyword: 'scale',
      }),
  },
  {
    label: 'createSuggestion:POST 集合,请求体透传,幂等键透传',
    method: 'POST',
    url: '/civic/suggestion',
    body: suggestionRequestBody,
    idempotencyKey: 'civic.suggestion:create-1',
    response: { suggestionId: 'sug_1', status: 'PENDING_REVIEW' },
    invoke: () =>
      civic.createSuggestion(suggestionRequestBody, {
        idempotencyKey: 'civic.suggestion:create-1',
      }),
  },
  {
    label: 'getSuggestions:GET 单项,路径参数替换 {suggestionId}',
    method: 'GET',
    url: '/civic/suggestions/sug_1',
    response: { suggestionId: 'sug_1', title: 'add fair scales', status: 'ASSIGNED' },
    invoke: () => civic.getSuggestions('sug_1'),
  },
  {
    label: 'replySuggestions:POST 动作端点 reply,路径参数 + 请求体',
    method: 'POST',
    url: '/civic/suggestions/sug_1/reply',
    body: suggestionReplyRequestBody,
    idempotencyKey: 'civic.suggestion:reply-1',
    response: { suggestionId: 'sug_1', verdict: 'ADOPTED', repliedAt: '2026-01-22T09:00:00Z' },
    invoke: () =>
      civic.replySuggestions('sug_1', suggestionReplyRequestBody, {
        idempotencyKey: 'civic.suggestion:reply-1',
      }),
  },
  {
    label: 'dispatchSuggestions:POST 动作端点 dispatch,路径参数 + 请求体',
    method: 'POST',
    url: '/civic/suggestions/sug_1/dispatch',
    body: suggestionDispatchRequestBody,
    idempotencyKey: 'civic.suggestion:dispatch-1',
    response: { suggestionId: 'sug_1', status: 'ASSIGNED', department: 'market bureau' },
    invoke: () =>
      civic.dispatchSuggestions('sug_1', suggestionDispatchRequestBody, {
        idempotencyKey: 'civic.suggestion:dispatch-1',
      }),
  },

  // ── 民生项目 H-01 / H-02 ──
  {
    label: 'listProjects:GET 集合,查询参数拼进 URL',
    method: 'GET',
    url: '/civic/projects?page=1&pageSize=10&status=ONGOING&keyword=park',
    response: { list: [], total: 0, page: 1, pageSize: 10 },
    invoke: () => civic.listProjects({ page: 1, pageSize: 10, status: 'ONGOING', keyword: 'park' }),
  },
  {
    label: 'createProjects:POST 集合,请求体与幂等键透传',
    method: 'POST',
    url: '/civic/projects',
    body: projectPublishRequestBody,
    idempotencyKey: 'civic.project:publish-1',
    response: { projectId: 'prj_1', status: 'PLANNED' },
    invoke: () =>
      civic.createProjects(projectPublishRequestBody, {
        idempotencyKey: 'civic.project:publish-1',
      }),
  },
  {
    label: 'getProjects:GET 单项,路径参数替换 {projectId}',
    method: 'GET',
    url: '/civic/projects/prj_1',
    response: { projectId: 'prj_1', title: 'pocket park', status: 'ONGOING', progress: 45 },
    invoke: () => civic.getProjects('prj_1'),
  },
  {
    label: 'updateProjectsProgress:PUT 进度同步,路径参数 + 请求体',
    method: 'PUT',
    url: '/civic/projects/prj_1/progress',
    body: projectProgressRequestBody,
    idempotencyKey: 'civic.project:progress-1',
    response: { projectId: 'prj_1', updatedAt: '2026-05-15T10:00:00Z' },
    invoke: () =>
      civic.updateProjectsProgress('prj_1', projectProgressRequestBody, {
        idempotencyKey: 'civic.project:progress-1',
      }),
  },
  {
    label: 'commentProjects:POST 动作端点 comment,路径参数 + 请求体',
    method: 'POST',
    url: '/civic/projects/prj_1/comment',
    body: projectCommentRequestBody,
    idempotencyKey: 'civic.project:comment-1',
    response: { commentId: 'cmt_1' },
    invoke: () =>
      civic.commentProjects('prj_1', projectCommentRequestBody, {
        idempotencyKey: 'civic.project:comment-1',
      }),
  },
  {
    label: 'getProjectsComments:GET 集合(带路径参数),查询参数拼进 URL',
    method: 'GET',
    url: '/civic/projects/prj_1/comments?page=2&pageSize=20',
    response: { list: [], total: 0, page: 2, pageSize: 20 },
    invoke: () => civic.getProjectsComments('prj_1', { page: 2, pageSize: 20 }),
  },
  {
    label: 'replyProjectsComments:POST 双层路径参数 + 动作端点 reply',
    method: 'POST',
    url: '/civic/projects/prj_1/comments/cmt_1/reply',
    body: projectCommentReplyRequestBody,
    idempotencyKey: 'civic.project:comment-reply-1',
    response: { commentId: 'cmt_1', repliedAt: '2026-01-20T09:00:00Z' },
    invoke: () =>
      civic.replyProjectsComments('prj_1', 'cmt_1', projectCommentReplyRequestBody, {
        idempotencyKey: 'civic.project:comment-reply-1',
      }),
  },

  // ── 行业圈层论坛 E-01 ──
  {
    label: 'createForumPost:POST 集合(资源名 post),请求体与幂等键透传',
    method: 'POST',
    url: '/civic/forum/post',
    body: forumPostRequestBody,
    idempotencyKey: 'civic.forum:post-1',
    response: { postId: 'fpost_1' },
    invoke: () =>
      civic.createForumPost(forumPostRequestBody, { idempotencyKey: 'civic.forum:post-1' }),
  },
  {
    label: 'listForumPosts:GET 集合,查询参数拼进 URL',
    method: 'GET',
    url: '/civic/forum/posts?page=1&pageSize=20&circle=catering&keyword=checklist',
    response: { list: [], total: 0, page: 1, pageSize: 20 },
    invoke: () =>
      civic.listForumPosts({ page: 1, pageSize: 20, circle: 'catering', keyword: 'checklist' }),
  },
  {
    label: 'getForumPosts:GET 单项,路径参数替换 {postId}',
    method: 'GET',
    url: '/civic/forum/posts/fpost_1',
    response: { postId: 'fpost_1', circle: 'catering', title: 'kitchen self-check' },
    invoke: () => civic.getForumPosts('fpost_1'),
  },
  {
    label: 'replyForumPosts:POST 回帖,路径参数 + 请求体',
    method: 'POST',
    url: '/civic/forum/posts/fpost_1/reply',
    body: forumReplyRequestBody,
    idempotencyKey: 'civic.forum:reply-1',
    response: { replyId: 'freply_1' },
    invoke: () =>
      civic.replyForumPosts('fpost_1', forumReplyRequestBody, {
        idempotencyKey: 'civic.forum:reply-1',
      }),
  },

  // ── 优质小店 E-02 ──
  {
    label: 'listShopsRecommended:GET 集合(末段 recommended),查询参数拼进 URL',
    method: 'GET',
    url: '/civic/shops/recommended?page=1&pageSize=20&industry=catering',
    response: { list: [], total: 0, page: 1, pageSize: 20 },
    invoke: () => civic.listShopsRecommended({ page: 1, pageSize: 20, industry: 'catering' }),
  },
  {
    label: 'createShopsReviews:POST 点评,路径参数 {merchantId} + 请求体',
    method: 'POST',
    url: '/civic/shops/m_1/reviews',
    body: shopReviewRequestBody,
    idempotencyKey: 'civic.shop:review-1',
    response: { reviewId: 'srv_1' },
    invoke: () =>
      civic.createShopsReviews('m_1', shopReviewRequestBody, {
        idempotencyKey: 'civic.shop:review-1',
      }),
  },

  // ── 商户动态流 E-04 ──
  {
    label: 'listPosts:GET 集合,查询参数(含可选 merchantId)拼进 URL',
    method: 'GET',
    url: '/civic/posts?page=1&pageSize=20&merchantId=m_1',
    response: { list: [], total: 0, page: 1, pageSize: 20 },
    invoke: () => civic.listPosts({ page: 1, pageSize: 20, merchantId: 'm_1' }),
  },
  {
    label: 'createPosts:POST 发布动态,请求体与幂等键透传',
    method: 'POST',
    url: '/civic/posts',
    body: merchantPostRequestBody,
    idempotencyKey: 'civic.post:create-1',
    response: { postId: 'mpost_1', status: 'REVIEWING' },
    invoke: () =>
      civic.createPosts(merchantPostRequestBody, { idempotencyKey: 'civic.post:create-1' }),
  },
]

/** 契约里 civic 的 20 个 operation 对应的 20 个导出函数(名字由 naming.ts 派生) */
const EXPECTED_FUNCTIONS = [
  'listSuggestion',
  'createSuggestion',
  'getSuggestions',
  'replySuggestions',
  'dispatchSuggestions',
  'listProjects',
  'createProjects',
  'getProjects',
  'updateProjectsProgress',
  'commentProjects',
  'getProjectsComments',
  'replyProjectsComments',
  'createForumPost',
  'listForumPosts',
  'getForumPosts',
  'replyForumPosts',
  'listShopsRecommended',
  'createShopsReviews',
  'listPosts',
  'createPosts',
] as const

beforeEach(() => {
  calls = []
  respond = () => ok(null)
  setTransportAdapter(testAdapter)
})

afterEach(() => {
  setTransportAdapter(null)
})

describe('civic 端点模块', () => {
  it('导出函数数为 20,且与契约 operation 一一对应', () => {
    const exportedFunctions = Object.entries(civic)
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) => name)
      .sort()

    expect(exportedFunctions).toEqual([...EXPECTED_FUNCTIONS].sort())
    expect(exportedFunctions).toHaveLength(20)
  })

  describe('表驱动:路径/方法/参数正确 + 返回值解包', () => {
    for (const endpointCase of CASES) {
      it(endpointCase.label, async () => {
        respond = () => ok(endpointCase.response)

        const result = await endpointCase.invoke()

        // 一次调用只发一次请求,且地址里不再残留契约的 `{param}` 占位符
        expect(calls).toHaveLength(1)
        expect(calls[0].url).toBe(endpointCase.url)
        expect(calls[0].url).not.toContain('{')
        expect(calls[0].method?.toUpperCase()).toBe(endpointCase.method)

        // 读操作不带请求体;写操作按 JSON 序列化后发出
        if (endpointCase.body === undefined) {
          expect(calls[0].data).toBeUndefined()
        } else {
          expect(JSON.parse(calls[0].data as string)).toEqual(endpointCase.body)
        }

        // 幂等键只透传、不生成:给了就在这里,没给就不出现在读请求上
        expect(headerOf('Idempotency-Key')).toBe(endpointCase.idempotencyKey)

        // 返回值是信封内的 data,调用方不再自己判 code
        expect(result).toEqual(endpointCase.response)
      })
    }
  })
})