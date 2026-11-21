import { Progress, theme, Upload as AntdUpload } from 'antd'
import type { ComponentType, CSSProperties, ReactNode } from 'react'
import { VerifyAbnormalIcon, VerifyCompliantIcon, VerifyPendingIcon } from '../icons'

/**
 * 上传区容器(spec「上传区统一覆盖证照、证据与拍照即传」,tasks 1.9)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:accept 原样透传给底层 Upload 的文件选择 input;uploading 态的进度呈现
 *   沿用底层 Progress(percent / size small / 不显示数字),进度语义不自绘(design.md D3);
 * - 收窄:beforeUpload 固化返回 false —— 选择即整批交出、组件绝不内建上传请求
 *   (design.md D5:上传契约未定,请求由调用方注入,契约裁定后只新增调用方适配);
 *   showUploadList 固化 false —— 图元列表由 items 受控渲染,不使用底层内部列表;
 *   触发按钮为原生 button(缺省文案「拍照上传」);核验三档徽标自绘,图形一律取自
 *   ../icons 图标层(图标 + 文字并用,浅底深字取主题令牌);除上述外不透传任何底层属性;
 * - 断言:「核验状态三档」「失败可重试」「选择即交出、无内建请求」「uploading 进度」
 *   (Upload.test.tsx)。
 *
 * 证照 / 证据 / 拍照即传三类场景共用本组件,差异全在调用方(数据与回填),组件无场景分支。
 * onRetry 未提供时不渲染「重试」按钮 —— 无处理器的按钮是死控件,失败反馈仍由
 * failureReason 文本承担;调用方接入 onRetry 后,spec「失败 MUST 给可重试反馈」完整成立。
 */

/** 核验结论三档(spec:上传后呈现待核验 / 合规 / 异常之一) */
type VerificationStatus = 'pending' | 'compliant' | 'abnormal'

/** 单个上传图元:全部字段由调用方驱动(受控) */
export interface UploadItem {
  /** 调用方持有的稳定键,重试回调以它定位 */
  key: string
  /** 展示名(通常为文件名) */
  name: string
  /** 生命周期:pending 待指令 / uploading 上传中 / success 完成 / error 失败 */
  status: 'pending' | 'uploading' | 'success' | 'error'
  /** uploading 态进度(0-100),由调用方回填 */
  progress?: number
  /** 上传完成后的核验结论,提供时渲染核验徽标 */
  verification?: VerificationStatus
  /** error 态的失败原因,呈现给用户 */
  failureReason?: string
}

export interface UploadProps {
  /** 区域可访问名称(必填) */
  label: string
  /** 受控图元列表:列表与各图元状态完全由调用方驱动 */
  items: readonly UploadItem[]
  /** 文件选择回调:选择即整批交出,上传由调用方执行(design.md D5) */
  onSelect: (files: File[]) => void
  /** 失败重试回调,以 item.key 定位;未提供时不渲染「重试」按钮 */
  onRetry?: (key: string) => void
  /** 接受的文件类型,原样透传给底层 input 的 accept */
  accept?: string
  /** 触发按钮文案,缺省「拍照上传」(UI设计规范.md:187 拍照上传卡) */
  triggerText?: string
  /** 业务字段回填槽位(如 OCR 识别结果回填到表单) */
  itemExtra?: (item: UploadItem) => ReactNode
  /** 断言定位标识,缺省 'upload' */
  testId?: string
}

/** 触发按钮缺省文案(拍照即传场景;证照/证据场景由调用方覆盖 triggerText) */
const DEFAULT_TRIGGER_TEXT = '拍照上传'

/** 图标容器样式:随字号缩放(width/height 取 1em),不参与文字排版(同 StatusBadge) */
const ICON_STYLE: CSSProperties = { display: 'block', flexShrink: 0 }

/** 核验三档:文案(图标与文字并用,不只靠颜色,apps/docs/03:74) */
const VERIFICATION_META: Record<VerificationStatus, { label: string }> = {
  /** 待核验:上传完成,核验结论未出(warning 档) */
  pending: { label: '待核验' },
  /** 合规:通过核验(success 档) */
  compliant: { label: '合规' },
  /** 异常:核验不通过(error 档) */
  abnormal: { label: '异常' },
}

/**
 * 核验档位 → 具名图标:图形一律来自 ../icons 图标层(spec「图标只有一处来源」、design.md D4),
 * 本组件不持有任何图形定义。
 */
const VERIFICATION_ICONS: Record<VerificationStatus, ComponentType<{ style?: CSSProperties }>> = {
  pending: VerifyPendingIcon,
  compliant: VerifyCompliantIcon,
  abnormal: VerifyAbnormalIcon,
}

/**
 * 核验徽标:图标(对读屏隐藏)+ 文字(即可访问名称),浅底深字。
 * 档位 → 令牌对取 theme.useToken()(由 UiThemeProvider 注入 tokens.ts 映射),
 * 组件内无字面色值(UI设计规范.md:180 口径)。根节点带 data-verification 供断言。
 */
function VerificationBadge({ verification }: { verification: VerificationStatus }) {
  const { token } = theme.useToken()
  const meta = VERIFICATION_META[verification]
  // 具名图标(对读屏隐藏由图标层固化),与档位文字并存
  const VerificationIcon = VERIFICATION_ICONS[verification]

  const tokenPairs: Record<VerificationStatus, { readonly fg: string; readonly bg: string }> = {
    pending: { fg: token.colorWarning, bg: token.colorWarningBg },
    compliant: { fg: token.colorSuccess, bg: token.colorSuccessBg },
    abnormal: { fg: token.colorError, bg: token.colorErrorBg },
  }
  const { fg, bg } = tokenPairs[verification]

  const style: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: token.paddingXXS,
    paddingInline: token.paddingXXS,
    borderRadius: token.borderRadiusSM,
    background: bg,
    color: fg,
    fontSize: token.fontSizeSM,
    lineHeight: token.lineHeight,
    whiteSpace: 'nowrap',
  }

  return (
    <span style={style} data-verification={verification}>
      <VerificationIcon style={ICON_STYLE} />
      {meta.label}
    </span>
  )
}

/**
 * 上传区(受控):文件选择交给调用方,进度 / 核验 / 失败 / OCR 回填全由 items 驱动。
 * 根节点为带可访问名称的 section;图元列表为 ul/li,每项带 data-item-key 与 data-status。
 */
export function Upload({
  label,
  items,
  onSelect,
  onRetry,
  accept,
  triggerText = DEFAULT_TRIGGER_TEXT,
  itemExtra,
  testId = 'upload',
}: UploadProps) {
  const { token } = theme.useToken()

  const listStyle: CSSProperties = {
    listStyle: 'none',
    margin: 0,
    padding: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: token.marginXS,
  }
  const itemStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: token.paddingXXS,
    padding: token.paddingSM,
    border: `1px solid ${token.colorSplit}`,
    borderRadius: token.borderRadius,
    background: token.colorBgContainer,
  }
  const nameRowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: token.paddingXS,
  }
  const errorRowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: token.paddingXS,
    color: token.colorError,
  }

  return (
    <section aria-label={label} data-testid={testId}>
      <AntdUpload
        accept={accept}
        beforeUpload={() => false}
        showUploadList={false}
        onChange={(info) => {
          // 选择即交出:originFileObj 过滤非空后整批交给调用方(绝不内建请求,D5);
          // 变更事件至少携带一个文件,空批次属退化输入,不触发空回调。
          // originFileObj 底层类型为 RcFile(File 的子类型),flatMap 走数组协变收进 File[]
          const files: File[] = info.fileList.flatMap((file) => {
            const origin = file.originFileObj
            return origin != null ? [origin] : []
          })
          if (files.length > 0) {
            onSelect(files)
          }
        }}
      >
        <button type="button">{triggerText}</button>
      </AntdUpload>
      {items.length > 0 ? (
        <ul style={listStyle}>
          {items.map((item) => (
            <li key={item.key} data-item-key={item.key} data-status={item.status} style={itemStyle}>
              <div style={nameRowStyle}>
                <span style={{ color: token.colorText }}>{item.name}</span>
                {item.verification ? <VerificationBadge verification={item.verification} /> : null}
              </div>
              {item.status === 'uploading' ? (
                <Progress percent={item.progress} size="small" showInfo={false} />
              ) : null}
              {item.status === 'error' ? (
                <div style={errorRowStyle}>
                  {item.failureReason ? <span>{item.failureReason}</span> : null}
                  {onRetry ? (
                    <button type="button" onClick={() => onRetry(item.key)}>
                      重试
                    </button>
                  ) : null}
                </div>
              ) : null}
              {itemExtra ? <div data-item-extra="">{itemExtra(item)}</div> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

export default Upload
