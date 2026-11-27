/**
 * M-03 档案与价目表维护页(openspec 变更 add-manage-backoffice-pages · 任务 2.1 / 2.2;
 * spec `manage-backoffice` 的「档案与价目表维护」Requirement;design.md D1 / D2 / D6)。
 *
 * 页面只做四件事(与 S-01 / S-02 的装配口径一致):
 * 1. **页面壳**:版心与唯一 `h1`「档案与价目表维护」交给 `PageLayout`;页面根不是 `<main>`
 *    (主地标由 RootLayout 唯一提供);
 * 2. **两个数据区各自四态**:档案(CRED-5)与价目表(CRED-6)各接一个 `DataStateBoundary`,
 *    任一区域加载 / 空 / 错误 / 无权限都不阻塞另一区域;骨架形状与成功态同构;
 * 3. **档案维护**:成功态渲染 `ArchiveForm`(字段与判脏、意图键提交都在特征模块内);
 * 4. **价目表维护**:成功态渲染 `PriceListEditor`(保存前即展示「将反映到一店一档公示页」)。
 *
 * 当前商户编号的来源(父 agent 裁决 D8):
 * - **只接受显式 `merchantId` 入参**:任务 7.1 登记 pageId M-03 后由路由用 `?merchantId=`
 *   注入;登录主体 `userId` 与商户主体不是同一概念,页面 MUST NOT 回落,否则会把用户 id
 *   当成商户 id 去读/写别人的档案(幂等键也会落在错的商户上);
 * - 未传、空白、含 `/` / `..` 等路径字符或超长时一律「商户编号未就绪」:不调用两个读 hook
 *   (因此不发任何查询请求),也不渲染可提交表单(因此没有写请求)。
 *
 * 路由不归本页:任务 7.1 统一在 `routes/pages.ts` 登记 pageId M-03;本文件只导出组件,
 * 路径常量取 `routes/paths.ts` 已有的 `MANAGE_PROFILE_PATH`(值 `/manage/shop`)。
 */
import { Empty, PageLayout } from '@minsheng/ui'
import { DataStateBoundary } from '../components/DataStateBoundary'
import { MANAGE_PROFILE_PATH } from '../routes/paths'
import { ArchiveForm } from '../features/manage/profile/ArchiveForm'
import { PriceListEditor } from '../features/manage/profile/PriceListEditor'
import { useMerchantProfile, usePriceList, isValidMerchantId } from '../features/manage/profile/data'

/** 页面标题:全页唯一 `h1` */
const PAGE_TITLE = '档案与价目表维护'

/** 两个数据区各自的可访问名称与结构标识(切换状态时容器不换) */
const ARCHIVE_LABEL = '商户档案'
const ARCHIVE_TEST_ID = 'manage-profile-archive'
const PRICE_LABEL = '价目表'
const PRICE_TEST_ID = 'manage-profile-price-list'

/** 骨架形状:档案是「主体信息 + 表单」,价目表是表格;行 / 列数与成功态同构 */
const ARCHIVE_SKELETON = { rows: 4, columns: 2 } as const
const PRICE_SKELETON = { rows: 4, columns: 5 } as const

/** 商户编号未就绪的统一说明:缺失与格式错误共用,不渲染可提交表单 */
const UNREADY_DESCRIPTION =
  '未获取到当前商户编号（缺失或格式不正确），请先以商户身份登录后再维护档案与价目表。'

export interface ManageProfilePageProps {
  /**
   * 当前商户编号(CRED-5/6/7 的路径参数)。
   * 只接受显式入参;缺省不为空,页面按「未就绪」处理,不回落会话 `userId`。
   */
  readonly merchantId?: string
}

export function ManageProfilePage({ merchantId }: ManageProfilePageProps = {}) {
  const resolvedMerchantId = merchantId ?? ''

  // 编号未就绪:在调用任何查询 hook 之前返回,保证「查询与写都零请求」
  if (!isValidMerchantId(resolvedMerchantId)) {
    return (
      <PageLayout title={PAGE_TITLE} testId="manage-profile-page">
        <Empty description={UNREADY_DESCRIPTION} />
      </PageLayout>
    )
  }

  return <ManageProfileContent merchantId={resolvedMerchantId} />
}

/**
 * 编号已就绪后的页面内容:两个查询在此组件内调用,四态互不阻塞。
 * 拆成子组件是为了让「未就绪」分支不调用任何 hook —— 否则 `enabled:false` 的查询仍会
 * 建立缓存键,「零请求」只能靠下游端点函数不调用来间接证明。
 */
function ManageProfileContent({ merchantId }: { readonly merchantId: string }) {
  const profile = useMerchantProfile(merchantId)
  const priceList = usePriceList(merchantId)

  return (
    <PageLayout title={PAGE_TITLE} testId="manage-profile-page">
      {/* 档案区:自己的四态容器;成功态内的字段、判脏与意图键提交都由 ArchiveForm 承担 */}
      <DataStateBoundary
        state={profile.state}
        label={ARCHIVE_LABEL}
        testId={ARCHIVE_TEST_ID}
        shape={ARCHIVE_SKELETON}
        onRetry={profile.retry}
        errorTitle="档案加载失败"
        emptyTitle="暂无档案数据"
        emptyDescription="该商户尚未建档，或档案暂不可用。"
      >
        {(detail) => (
          <ArchiveForm
            key={merchantId}
            merchantId={merchantId}
            archive={detail.archive}
            route={MANAGE_PROFILE_PATH}
          />
        )}
      </DataStateBoundary>

      {/* 价目表区:与档案区独立的四态容器;生效范围提示在保存前常驻(任务 2.2) */}
      <DataStateBoundary
        state={priceList.state}
        label={PRICE_LABEL}
        testId={PRICE_TEST_ID}
        shape={PRICE_SKELETON}
        onRetry={priceList.retry}
        errorTitle="价目表加载失败"
        emptyTitle="暂无价目表"
        emptyDescription="该商户尚未维护价目表。"
      >
        {(data) => (
          // 版本变化时重挂编辑器(服务端价目表已被其他操作更新),避免在旧版本上继续编辑
          <PriceListEditor
            key={`${merchantId}-${data.version}`}
            merchantId={merchantId}
            initial={data}
            route={MANAGE_PROFILE_PATH}
          />
        )}
      </DataStateBoundary>
    </PageLayout>
  )
}

export default ManageProfilePage