/**
 * M-04「证照上传 / OCR 预审」页面(openspec 变更 add-manage-backoffice-pages · 任务 3.1 / 3.2;
 * spec Requirement「证照上传与 OCR 结果」的两个 Scenario;design.md D1 / D2 / D5 / D7 / D8;
 * W2 验收 GAP 1 修复:页面级接入「当前证照档案」四态)。
 *
 * 页面只做装配,三块区域各有明确职责:
 * 1. **页面壳**:`PageContainer` 提供唯一 `h1` 与唯一一处面包屑;父级「经营工作台」可点击返回
 *    `/workspace`(路径常量取自 `routes/paths.ts`,本页不自写路径字面量,也不注册路由 ——
 *    路由登记属任务 7.1 的写域);
 * 2. **当前证照档案**:`useCertificateArchive`(CRED-5 一店一档)+ 页级 `DataStateBoundary`,
 *    加载 / 空 / 错误 / 无权限四态都在本页承载,任一态都不阻塞上传与 OCR 流程;
 *    空态判据由页面给(契约 `archive` / `license` 都是可选字段),不把空对象当成功渲染;
 * 3. **上传区**:`LicenseUploadForm`(证照类型 + 文件选择 + 提交),表单值由页面持有,
 *    失败后原样保留(选择文件后重试不用重新选,证照类型也不重置);
 * 4. **结果区**:`OcrResultView`(轮询进度 / 三态终止 / 置信度与人工复核提示),
 *    流程由 `useOcrFlow` 驱动(AI-1 创建任务 → 每 2s 调 AI-3,上限 15 次;成功 / 失败 / 超时各自停止)。
 *
 * 当前商户编号的来源(design.md D8 父 agent 裁决):
 * - **只**接受显式 `merchantId` 入参;任务 7.1 由路由以 `?merchantId=` 注入;
 * - MUST NOT 用会话 `userId` 回落:登录主体与商户主体不是同一概念,回落即臆造,猜错会把
 *   用户 id 当成商户 id 去查/写别人的档案;
 * - 任何来源都拿不到时不发任何请求,页面统一显示「商户编号未就绪」。为此「确有商户编号」
 *   与「未就绪」分成两个组件:未就绪分支不挂任何取数 hook,证明零请求不是靠 enabled 关掉的。
 *
 * 数据来源:只经 `features/manage/license` 的数据层(端点函数),页面不直连 `request()`(D2)。
 * 上传通道缺口(无 OSS 直传端点)见 `features/manage/license/types.ts` 与交付 NEEDS。
 */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { designTokens, Empty, PageContainer } from '@minsheng/ui'
import { DataStateBoundary } from '../components/DataStateBoundary'
import { MANAGE_LICENSE_PATH, WORKSPACE_PATH } from '../routes/paths'
import {
  CertificateArchiveCard,
  certificateImageKey,
  LicenseUploadForm,
  OcrResultView,
  requiresManualReview,
  useCertificateArchive,
  useOcrFlow,
} from '../features/manage/license'
import type {
  CertificateArchive,
  CertificateDocType,
  SelectedCertificateFile,
  UploadVerification,
} from '../features/manage/license'

/** 页面标题:路由注册表 M-04 的页面名(唯一 `h1`) */
const PAGE_TITLE = '证照上传 / OCR 预审'

/** 面包屑父级:经营工作台入口页(路径常量取自 routes/paths.ts) */
const PARENT_CRUMB_LABEL = '经营工作台'

/** 表单缺省证照类型:商户最常上传的营业执照(契约 `DocType` 有值,不由页面发明枚举) */
const DEFAULT_DOC_TYPE: CertificateDocType = 'BUSINESS_LICENSE'

/** 当前证照档案区:可访问名称与断言标识(四态切换时容器不换) */
const ARCHIVE_LABEL = '当前证照档案'
const ARCHIVE_TEST_ID = 'manage-license-archive'

/**
 * 档案区判空:该商户尚无档案、或档案里没有证照时落「空」态。
 * 契约 `archive` / `license` 都是可选字段,不判空就会把 `{}` 当成功渲染出一张空卡。
 */
const isArchiveEmpty = (detail: CertificateArchive): boolean =>
  detail.archive?.license === undefined

const CONTENT_STYLE = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['5'],
} as const

/** 三块区域统一卡片形态,与页面其他经营端区块保持一致 */
const SECTION_STYLE = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['3'],
  padding: designTokens.space['4'],
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
} as const

const SECTION_TITLE_STYLE = {
  margin: 0,
  fontSize: designTokens.fontSize.lg,
  fontWeight: 600,
  color: designTokens.color.text,
} as const

/** 没有商户编号时的页面说明:不渲染表单,也不发起任何必然打错主体的请求 */
const MERCHANT_NOT_READY_DESCRIPTION =
  '商户编号未就绪，请从经营工作台重新进入证照页后再上传证照或查看 OCR 结果。'

/**
 * 上传条目的核验结论:
 * - 轮询中 / 超时:待核验(结果还没出来,不能显示合规);
 * - 成功且无需人工复核:合规;低置信或服务端标记复核:仍待核验(交人工);
 * - 尚未提交 / 任何失败:不显示核验结论(失败由条目的失败态表达,不能同时显示「待核验」)。
 */
function verificationOf(
  phase: ReturnType<typeof useOcrFlow>['phase'],
  task: ReturnType<typeof useOcrFlow>['task'],
): UploadVerification {
  if (phase === 'polling' || phase === 'timeout') return 'pending'
  if (phase === 'succeeded') {
    return task !== null && !requiresManualReview(task) ? 'compliant' : 'pending'
  }
  return undefined
}

export interface ManageLicensePageProps {
  /**
   * 当前商户编号(CRED-5 的路径参数),由任务 7.1 的路由以 `?merchantId=` 注入。
   * 缺失 / 空白时页面显示「商户编号未就绪」且不发任何请求;不从会话 `userId` 回落(D8)。
   */
  readonly merchantId?: string
}

/** 外壳:唯一 `h1` / 面包屑 / 未就绪分支;没有商户编号时不挂载任何取数与提交流程 */
export function ManageLicensePage({ merchantId }: ManageLicensePageProps = {}) {
  const navigate = useNavigate()
  const readyMerchantId = merchantId?.trim() ?? ''

  return (
    <PageContainer
      title={PAGE_TITLE}
      breadcrumb={[
        {
          key: WORKSPACE_PATH,
          label: PARENT_CRUMB_LABEL,
          onNavigate: () => navigate(WORKSPACE_PATH),
        },
        { key: MANAGE_LICENSE_PATH, label: PAGE_TITLE },
      ]}
    >
      {readyMerchantId === '' ? (
        <Empty description={MERCHANT_NOT_READY_DESCRIPTION} />
      ) : (
        <LicensePageContent merchantId={readyMerchantId} />
      )}
    </PageContainer>
  )
}

/**
 * 有商户编号时的三块内容。独立成组件是为了让「未就绪」分支不挂 `useCertificateArchive` /
 * `useOcrFlow`:不发请求由组件是否挂载决定,而不是靠查询层的 enabled 兜底。
 */
function LicensePageContent({ merchantId }: { readonly merchantId: string }) {
  // 档案查询:enabled 恒真(本组件只在 merchantId 非空时挂载),四态由页面上的容器承载
  const archive = useCertificateArchive(merchantId, { isEmpty: isArchiveEmpty })
  const [docType, setDocType] = useState<CertificateDocType>(DEFAULT_DOC_TYPE)
  const [file, setFile] = useState<SelectedCertificateFile | null>(null)
  const flow = useOcrFlow()

  // 选择文件即回填对象键占位值(真实 OSS 直传端点缺失,见 types.ts;文件名已清洗);
  // 文件与类型都留在 state,失败后不丢失,重试时直接复用同一份请求体(useOcrFlow 内部保存)
  const handleSelectFiles = (files: File[]) => {
    const [picked] = files
    if (picked === undefined) return
    setFile({ name: picked.name, imageKey: certificateImageKey(picked) })
  }

  const handleSubmit = () => {
    if (file === null) return
    flow.submit({ imageKey: file.imageKey, docType })
  }

  return (
    <div style={CONTENT_STYLE}>
      {/* 当前证照档案:页级四态,与上传 / OCR 流程互不阻塞 */}
      <section data-testid="manage-license-archive-section" style={SECTION_STYLE}>
        <h2 style={SECTION_TITLE_STYLE}>{ARCHIVE_LABEL}</h2>
        <DataStateBoundary
          state={archive.state}
          label={ARCHIVE_LABEL}
          testId={ARCHIVE_TEST_ID}
          shape={{ rows: 2, columns: 2 }}
          onRetry={archive.retry}
          errorTitle="证照档案加载失败"
          emptyTitle="暂无证照档案"
          emptyDescription="该商户尚未上传证照，可先在上传区提交证照图像。"
        >
          {(detail) =>
            detail.archive === undefined ? null : <CertificateArchiveCard archive={detail.archive} />
          }
        </DataStateBoundary>
      </section>

      <LicenseUploadForm
        docType={docType}
        onDocTypeChange={setDocType}
        file={file}
        onSelectFiles={handleSelectFiles}
        phase={flow.phase}
        reason={flow.reason}
        onRetry={flow.retry}
        onSubmit={handleSubmit}
        verification={verificationOf(flow.phase, flow.task)}
      />
      <OcrResultView
        phase={flow.phase}
        task={flow.task}
        reason={flow.reason}
        attempts={flow.attempts}
        retryMode={flow.retryMode}
        onRetry={flow.retry}
      />
    </div>
  )
}

export default ManageLicensePage