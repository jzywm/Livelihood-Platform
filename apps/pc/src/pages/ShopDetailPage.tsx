/**
 * S-02 一店一档页面(openspec 变更 add-shop-detail-page · 任务 1.3 / 3.2 / 3.3 / 4.1;
 * spec shared-shop-detail 的「一店一档页面按登录身份可见」「商户不存在与动作出路」
 * 「两个数据区各自覆盖四态」,以及其余 Requirement 的页面级部分;
 * design.md D1 / D4 / D5 / D6 / D7)。
 *
 * 页面只做四件事:
 * 1. 页面壳(1.3):`PageContainer` 承载唯一 `h1`「一店一档」与唯一一处面包屑
 *    「找好店 > 一店一档」,父级「找好店」可点击返回 `/shops`(design D1:不叠 `PageLayout`,
 *    避免第二个 `h1` 与第二处面包屑);页面根用 `div` 而非 `<main>`——主地标由 `RootLayout`
 *    唯一提供;
 * 2. 档案区四态(4.1):CRED-04 经 `useMerchantDetail(id)` 取数,四态交给**档案区自己的**
 *    `DataStateBoundary`(`label="店铺档案"`、`testId="shop-archive"`);成功态内依次渲染
 *    主体头、档案六分区、价目表、承诺与禁购,并在成功态给「我要投诉」入口(3.3);
 * 3. 不存在态(3.2):`3006` / 404 走容器的 `notFound*` 槽位——标题「商户不存在或已下架」、
 *    动作为指向 `/shops` 的「返回找好店」(design D6);不自定义 `isNotFound`,容器的缺省判据
 *    (业务码 3006 / HTTP 404)即唯一口径,401 / 403 / 5xx 仍走各自原有的错误 / 无权限表达;
 * 4. 动态区(`ShopPosts`,已于 trim-pc-to-delivered-scope 任务 1.8 整卡下线):组件自带四态容器与
 *    重试,页面**不再包一层 boundary**,否则两个 state 会互相影响(design D5:两区各自四态、
 *    互不阻塞)。动态区的数据源 CIVIC 已裁(`docs/adr/03-裁剪说明.md` §3.2「`ShopPosts`(商户动态)
 *    → 删」),网关与 `services/civic` 目录都没有 `GET /civic/posts` 的实现,现由消费端总开关
 *    `PC_CONSUMER_OFFSCOPE_ENTRIES` 控制挂载:关闭时组件不入树,取数 hook 不执行、不发起
 *    `civic.listPosts` 请求,组件自带的 `h3` 与四态分区也随组件一起消失;改 true 即整卡恢复。
 *
 * 口径说明:
 * - 标题层级固定(裁决 R2):`h1` =「一店一档」(页面级,不取商户名)→ `h2` = 商户名
 *   (`ShopHeader`)/「价目表」(`PriceListSection`)→ `h3` = 档案六分区(`ArchiveCard`)
 *   与「店铺动态」(`ShopPosts` 自带,随开关下线)。页面**不**给动态区再补标题,否则同区块两个标题;
 * - 两个数据区各有自己的 `label` / `testId`,任一区域加载或失败都不让另一区域空白(4.1);
 *   开关关闭时页面只剩档案区一个数据区,打开后两区口径仍按原设计;
 *   档案区骨架取卡片形态、卡片数 = 六分区数,与成功态的档案分区同构(`Skeleton` 的占位块
 *   裁剪能力缺口已由 `DataStateBoundary` 文件头登记,本页不另写第二套骨架);
 * - 投诉动作只做跳转与预填(design D7):`/complaints/new?merchantId=<encodeURIComponent(id)>`,
 *   不实现投诉表单、不跳未交付的 S-03 / S-06、不放禁用按钮冒充可用功能;
 *   入口只在档案成功态出现——不存在态没有可信的 `merchantId` 可预填(3.2 / 4.2 文档 §4-5);
 *   且入口目标 S-09 属「非 PC 承载入口」,整条动作行由 `PC_CONSUMER_OFFSCOPE_ENTRIES` 控制
 *   (fix-shop-detail-complaint-entry):关闭态不渲染,避免可见 CTA 直达「页面不存在」;
 * - 不写角色判断(spec「任一登录角色可查看」;未登录拦截在路由层 `RequireAuth`);
 * - 不接路由映射:`routes/**` 归 `enable-shared-pages`,本文件只导出组件。
 */
import type { CSSProperties } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { PageContainer, designTokens } from '@minsheng/ui'
import type { ApiError } from '@minsheng/api-client'
import { DataStateBoundary } from '../components/DataStateBoundary'
import type { RegionCardsShape } from '../components/DataStateBoundary'
import { PC_CONSUMER_OFFSCOPE_ENTRIES } from '../features/home/offScopeEntries'
import { ShopHeader } from '../features/shop-detail/ShopHeader'
import { ArchiveSections } from '../features/shop-detail/ArchiveSections'
import { PriceListSection } from '../features/shop-detail/PriceListSection'
import { CommitmentBlock } from '../features/shop-detail/CommitmentBlock'
import { ShopPosts } from '../features/shop-detail/ShopPosts'
import { useMerchantDetail } from '../features/shop-detail/data/merchant'

/** 页面标题:全页唯一 `h1`,固定为业务名「一店一档」,不取商户名(裁决 R2) */
const PAGE_TITLE = '一店一档'

/** 面包屑父级:找好店列表页,可点击返回(design D1) */
const PARENT_CRUMB_LABEL = '找好店'
const PARENT_CRUMB_PATH = '/shops'

/** 档案区可访问名称与结构标识(4.1:两个区域各有自己的 label / testId) */
const ARCHIVE_LABEL = '店铺档案'
const ARCHIVE_TEST_ID = 'shop-archive'

/** 错误态标题槽位:失败原因与 kind 提示仍由容器按 `ApiError.kind` 映射,页面只给业务标题 */
const ARCHIVE_ERROR_TITLE = '商户档案加载失败'

/**
 * 不存在态文案与动作(3.2 / 4.2 文档 §4):标题照 spec,动作指向找好店列表。
 * 说明取 4.2 文档 §4 的「说明」栏原文(不含该行后面的实现说明)——它讲清「为什么不存在 + 出路」,
 * 且不与标题同句重复;容器缺省说明是服务端 `message`,与标题常常同句,故此处显式覆盖。
 */
const NOT_FOUND_TITLE = '商户不存在或已下架'
const NOT_FOUND_DESCRIPTION = '该商户可能已下架，或链接地址有误；请返回找好店重新选择。'
const NOT_FOUND_ACTION_LABEL = '返回找好店'

/** 无权限态动作(4.2 文档 §2):403 时引导回列表,不给重试(重试不改变权限) */
const FORBIDDEN_ACTION_LABEL = '返回找好店'

/** 投诉动作(3.3 / design D7):只做跳转与预填,目标页与参数名取契约口径 */
const COMPLAINT_LABEL = '我要投诉'
const COMPLAINT_PATH = '/complaints/new'

/**
 * 档案区骨架形状:卡片形态、卡片数 = 六分区数。
 * 成功态是一张档案卡内并列的六个分区(证照 / 处罚 / 抽检 / 投诉率 / 好评率 / 信用分),
 * 故骨架按「六块卡区」与最终结构同构;`withAvatar` / `withMedia` 声明为 `false` 表示成功态
 * 没有头像块与图片块(声明位语义见 `DataStateBoundary` 的 `RegionCardsShape`)。
 */
const ARCHIVE_SHAPE: RegionCardsShape = {
  shape: 'cards',
  count: 6,
  withAvatar: false,
  withMedia: false,
}

/** 页面内容:两个数据区纵向排列,间距取 8pt 栅格的 `space['6']` */
const CONTENT_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['6'],
}

/** 档案成功态的动作行:与主体信息分开一行,窄屏自动换行 */
const ACTION_ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['2'],
}

/** 投诉入口:文字链形态(只做跳转与预填,不实现表单) */
const COMPLAINT_LINK_STYLE: CSSProperties = {
  color: designTokens.color.primary,
  fontSize: designTokens.fontSize.md,
}

/**
 * 「对象不存在」判据:业务码 `3006`(资源不存在)或 HTTP 404,与 `DataStateBoundary` 的
 * 缺省判据同源(design D6)。
 *
 * 本函数**只用于**决定动态区是否存在(3.2 / 4.2 文档 §4-2:不存在态整页替换,不渲染动态区),
 * **不**作为 `isNotFound` 传给容器——容器的缺省判据就是唯一口径,页面不覆盖、不收窄也不放宽,
 * 因此 401 / 403 / 5xx 的判定仍完全由容器负责。
 */
const isObjectMissing = (error: ApiError): boolean => error.code === 3006 || error.status === 404

export function ShopDetailPage() {
  // id 取路由参数(仓库路由 `/shops/:id`);缺失时为空串,取数层按「参数未就绪」不发请求
  const { id = '' } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { state, retry } = useMerchantDetail(id)

  // 不存在态是整页状态(4.2 文档 §1-1):动态区随之消失,不留在不存在说明的下方
  const objectMissing = state.status === 'error' && isObjectMissing(state.error)

  /**
   * 动态区是否挂载 = 总开关 && 非不存在态。
   *
   * 依据 ADR §3.2(CIVIC 已裁,`ShopPosts` 要删)与 design D2(开关常量 + 条件渲染,不写注释代码):
   * - 开关关闭(当前交付口径):`ShopPosts` 不进入组件树 → `useShopPosts` 不执行 → 不请求已删除的
   *   `GET /civic/posts`(`civic.listPosts`);组件自带的 `h3`「店铺动态」与四态分区一并消失,
   *   页面不留空标题或空分区;
   * - 开关打开:整卡恢复(组件与取数层 `features/shop-detail/data/posts.ts` 均保留,不物理删除)。
   */
  const postsVisible = PC_CONSUMER_OFFSCOPE_ENTRIES && !objectMissing

  return (
    // 页面根用 div 而非 main:主地标由外层 RootLayout 唯一提供,页面内再包 main 会形成嵌套主地标
    <div data-testid="shop-detail-page">
      <PageContainer
        title={PAGE_TITLE}
        // 面包屑只由 PageContainer 一处提供(design D1「不出现第二处面包屑」):
        // 父级「找好店」可点击返回列表,当前项「一店一档」不可点击
        breadcrumb={[
          {
            key: 'shops',
            label: PARENT_CRUMB_LABEL,
            onNavigate: () => navigate(PARENT_CRUMB_PATH),
          },
          { key: 'shop-detail', label: PAGE_TITLE },
        ]}
        testId="shop-detail-page-container"
      >
        <div data-testid="shop-detail-content" style={CONTENT_STYLE}>
          {/* 档案区:自己的四态容器(标签 / 结构标识独立于动态区)。
              成功态内渲染主体头、档案六分区、价目表、承诺与禁购 + 投诉入口;
              不存在态用 notFound* 槽位,跳过整个成功态子树(不渲染主体头 / 分区 / 投诉)。 */}
          <DataStateBoundary
            state={state}
            label={ARCHIVE_LABEL}
            testId={ARCHIVE_TEST_ID}
            shape={ARCHIVE_SHAPE}
            onRetry={retry}
            errorTitle={ARCHIVE_ERROR_TITLE}
            notFoundTitle={NOT_FOUND_TITLE}
            notFoundDescription={NOT_FOUND_DESCRIPTION}
            notFoundAction={<Link to={PARENT_CRUMB_PATH}>{NOT_FOUND_ACTION_LABEL}</Link>}
            forbiddenAction={<Link to={PARENT_CRUMB_PATH}>{FORBIDDEN_ACTION_LABEL}</Link>}
          >
            {(detail) => (
              <>
                {/* 档案缺失:`ShopHeader` 的守卫只认 `undefined`,故先把运行时的 null 归一成 undefined,
                    两处(主体头 / 六分区)口径一致,都不解引用 null 的 archive */}
                <ShopHeader
                  archive={detail.archive ?? undefined}
                  commitment={detail.commitment}
                  ageGate={detail.ageGate}
                />
                {/* 投诉入口只在档案成功态出现,id 经 encodeURIComponent 处理(3.3)。
                    入口目标是 S-09 `/complaints/new`,属「非 PC 承载入口」:开关关闭时整条入口
                    (连同动作行)不进入组件树,避免渲染出一条直达「页面不存在」的可见 CTA;
                    与首页快捷入口共用同一开关,打开开关即连同首页一并恢复。 */}
                {PC_CONSUMER_OFFSCOPE_ENTRIES ? (
                  <div data-testid="shop-detail-actions" style={ACTION_ROW_STYLE}>
                    <Link
                      data-testid="shop-complaint-link"
                      to={`${COMPLAINT_PATH}?merchantId=${encodeURIComponent(id)}`}
                      style={COMPLAINT_LINK_STYLE}
                    >
                      {COMPLAINT_LABEL}
                    </Link>
                  </div>
                ) : null}
                {/* 契约里 `archive` 是可选字段,运行时还可能是 `null`(缺失对象常写成 null):
                    `== null` 让 null 与 undefined 同待遇——不渲染六分区,也不自拟「整档为空」
                    文案(4.2 文档只定义分区级空态),价目表 / 承诺 / 动态区仍按各自数据呈现;
                    若只判 `=== undefined`,null 会漏给 `ArchiveSections`(它解引用 `archive.name`)→ 白屏 */}
                {detail.archive == null ? null : <ArchiveSections archive={detail.archive} />}
                <PriceListSection priceList={detail.priceList} />
                <CommitmentBlock commitment={detail.commitment} ageGate={detail.ageGate} />
              </>
            )}
          </DataStateBoundary>

          {/* 动态区:组件自带四态容器与重试,页面不再包 boundary,两个 state 互不影响;
              不存在态整页替换时动态区不渲染(没有可信的商户可展示)。
              该区整卡挂总开关(tasks 1.8):CIVIC 已裁、`GET /civic/posts` 已随服务删除
              (ADR §3.2「ShopPosts(商户动态)→ 删」),故开关关闭时不挂载 `ShopPosts`——
              取数 hook 不执行、不发起 `civic.listPosts`,组件自带的 `h3` 与四态分区也一并消失,
              页面不会留下空标题或空分区;开关改 true 即恢复(组件与取数层均保留)。 */}
          {postsVisible ? <ShopPosts merchantId={id} /> : null}
        </div>
      </PageContainer>
    </div>
  )
}

export default ShopDetailPage
