/**
 * civic(民生服务)联调 handler —— 只承接 `GET /civic/posts` 一个端点(本变更任务 3.4)。
 *
 * 与另外 9 个「无后端服务」不同:CIVIC 已有后端实现,但**网关目前只放开了 acc 路由**,
 * civic 路由未开放,开发态拿不到 S-02 动态流数据。本 handler 是「有实现但网关未路由」
 * 的例外,对应联调口径 P-22;因此不把它并入 `fallback.ts` 的 9 服务前缀表,其余
 * `/civic/*` 端点仍保持直连网关,不在此扩展。
 *
 * 契约:`services/civic/docs/openapi.yaml` 的 `GET /civic/posts`
 * (响应 `MerchantPostPage`:`{ list, total, page, pageSize }`)。
 *
 * `mediaKeys` 是 OSS 对象键而不是 URL:mock 只回键(见 `merchantPosts` 的样本),
 * 由页面/上传层按自己的域名拼地址,这里不得拼成可访问链接。
 */
import { http } from 'msw'
import type { civic } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockData } from '../types'

type Paths = civic.ContractPaths
type MerchantPostPage = MockData<Paths, '/civic/posts', 'get'>
type MerchantPostItem = NonNullable<MerchantPostPage['list']>[number]

/**
 * 动态流联调数据:merchantId 与 `handlers/cred.ts` 的商户列表对齐,
 * S-01 卡片点进 S-02 后可直接用同一 id 验证动态流。
 * 其中混入 `REVIEWING`(审核中)与 `REJECTED`(已拦截)样本:契约要求审核未通过的动态
 * 不展示,handler 必须只回 `PUBLISHED`,而不是把样本原样返回。
 */
const merchantPosts: MerchantPostItem[] = [
  {
    postId: 'mpost_20260115001',
    merchantId: 'mer_202601001',
    merchantName: '张*农资',
    type: 'IMAGE',
    content: '新到复合肥 50kg 装,本周到货',
    mediaKeys: ['civic/post/2026/01/15/p001.jpg', 'civic/post/2026/01/15/p002.jpg'],
    status: 'PUBLISHED',
    createdAt: '2026-01-15T01:00:00Z',
  },
  {
    postId: 'mpost_20260115002',
    merchantId: 'mer_202601001',
    merchantName: '张*农资',
    type: 'TEXT',
    content: '今日营业至 20:00,农技咨询照常',
    status: 'PUBLISHED',
    createdAt: '2026-01-15T00:30:00Z',
  },
  {
    postId: 'mpost_20260115003',
    merchantId: 'mer_202601001',
    merchantName: '张*农资',
    type: 'VIDEO',
    content: '仓库实拍',
    mediaKeys: ['civic/post/2026/01/15/v001.mp4'],
    status: 'REVIEWING',
    createdAt: '2026-01-15T02:00:00Z',
  },
  {
    postId: 'mpost_20260114004',
    merchantId: 'mer_202601001',
    merchantName: '张*农资',
    type: 'IMAGE',
    content: '违规内容样本(已被拦截)',
    mediaKeys: ['civic/post/2026/01/14/p004.jpg'],
    status: 'REJECTED',
    createdAt: '2026-01-14T02:00:00Z',
  },
  {
    postId: 'mpost_20260115005',
    merchantId: 'mer_202601004',
    merchantName: '陈*饭店',
    type: 'IMAGE',
    content: '明厨亮灶,今日食材已验收',
    mediaKeys: ['civic/post/2026/01/15/p005.jpg'],
    status: 'PUBLISHED',
    createdAt: '2026-01-15T01:30:00Z',
  },
  {
    postId: 'mpost_20260115006',
    merchantId: 'mer_202601004',
    merchantName: '陈*饭店',
    type: 'TEXT',
    content: '午市套餐已上架',
    status: 'PUBLISHED',
    createdAt: '2026-01-15T00:10:00Z',
  },
  {
    postId: 'mpost_20260115007',
    merchantId: 'mer_202601002',
    merchantName: '王*果园',
    type: 'IMAGE',
    content: '新到红富士苹果',
    mediaKeys: ['civic/post/2026/01/15/p007.jpg'],
    status: 'PUBLISHED',
    createdAt: '2026-01-15T01:10:00Z',
  },
]

export const civicHandlers = [
  http.get(apiPattern('/civic/posts'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const url = new URL(request.url)
    const merchantId = url.searchParams.get('merchantId')?.trim() ?? ''

    // 审核未通过/被拒的动态不展示(契约明文),再按 merchantId 收窄到店铺主页动态流
    const published = merchantPosts.filter((post) => post.status === 'PUBLISHED')
    const visible =
      merchantId === ''
        ? published
        : published.filter((post) => post.merchantId === merchantId)

    // 分页交给统一装配:`empty` 场景由 paginate 收敛为 list=[] / total=0
    const page: MerchantPostPage = paginate(visible, request)
    return ok(page)
  }),
]