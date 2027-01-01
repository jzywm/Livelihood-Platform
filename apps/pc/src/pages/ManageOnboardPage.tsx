import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Drawer, PageLayout, SectionTitle, designTokens } from '@minsheng/ui'
import { ApiError, aicore as aicoreApi, cred as credApi } from '@minsheng/api-client'
import { MANAGE_ONBOARD_PATH, MANAGE_PRODUCTS_PATH } from '../routes/paths'
import { useIntentKey } from '../hooks/useIntentKey'

const CATEGORIES = ['农资', '食材'] as const
const INTENT = 'cred.onboard'

const labelStyle = { display: 'block', marginBottom: designTokens.space['1'] } as const
const inputStyle = {
  width: '100%',
  padding: designTokens.space['2'],
  marginBottom: designTokens.space['3'],
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
} as const

function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 3001) return '请先完成实名认证'
    if (error.code === 3003) return '证照核验不通过，请重新上传'
    if (error.code === 3008) return '请勿重复提交，请稍后重试'
    if (error.code === 1002) return '请检查填写内容是否完整、格式是否正确'
  }
  return '提交失败，请稍后重试'
}

/** M-02 商户入驻：只采集 MerchantOnboardRequest 契约字段，不采集联系人信息。 */
export function ManageOnboardPage() {
  const [open, setOpen] = useState(true)
  const [licenseNo, setLicenseNo] = useState('')
  const [legalPerson, setLegalPerson] = useState('')
  const [scope, setScope] = useState('')
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('农资')
  const [licenseImageKey, setLicenseImageKey] = useState('')
  const [permitImageKey, setPermitImageKey] = useState('')
  const [uploading, setUploading] = useState<'license' | 'permit' | null>(null)
  const [feedback, setFeedback] = useState('')
  const [merchantId, setMerchantId] = useState('')

  const intent = useIntentKey({
    intent: INTENT,
    payload: { licenseNo, legalPerson, scope, category, licenseImageKey, permitImageKey },
    route: MANAGE_ONBOARD_PATH,
  })

  const upload = async (file: File, docType: 'BUSINESS_LICENSE' | 'PERMIT'): Promise<string> => {
    const ticket = await aicoreApi.createOcrUploads({ fileName: file.name, docType })
    await aicoreApi.uploadOcrImage(ticket.uploadUrl, file)
    return ticket.imageKey
  }

  const handleFile = async (
    file: File | undefined,
    docType: 'BUSINESS_LICENSE' | 'PERMIT',
  ): Promise<void> => {
    if (!file) return
    setFeedback('')
    setUploading(docType === 'BUSINESS_LICENSE' ? 'license' : 'permit')
    try {
      const key = await upload(file, docType)
      if (docType === 'BUSINESS_LICENSE') setLicenseImageKey(key)
      else setPermitImageKey(key)
    } catch {
      setFeedback('证照上传失败，请重试')
    } finally {
      setUploading(null)
    }
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setFeedback('')
    setMerchantId('')
    if (!licenseNo.trim() || !legalPerson.trim() || !scope.trim() || !licenseImageKey) {
      setFeedback('请填写完整必填项并上传营业执照')
      return
    }
    if (scope.length > 2000) {
      setFeedback('经营范围不能超过 2000 字')
      return
    }
    let createdId = ''
    const outcome = await intent.submit(async ({ key }) => {
      try {
        const result = await credApi.createMerchant(
          {
            licenseNo: licenseNo.trim(),
            licenseImageKey,
            ...(permitImageKey ? { permitImageKey } : {}),
            legalPerson: legalPerson.trim(),
            scope: scope.trim(),
            category,
          },
          key,
        )
        createdId = result.merchantId
        return { status: 200, code: 0 }
      } catch (error) {
        setFeedback(errorText(error))
        throw error
      }
    })
    if (outcome === 'success') {
      setMerchantId(createdId)
      setOpen(false)
    } else if (outcome === 'unknown') {
      setFeedback('提交结果未知，请先核对是否已入驻，不要重复提交')
    } else {
      setFeedback((current) => current || '提交失败，请稍后重试')
    }
  }

  return (
    <PageLayout title="商户入驻" testId="manage-onboard-page">
      <SectionTitle>商户入驻申请</SectionTitle>
      {merchantId ? (
        <div role="status" data-testid="onboard-success">
          <p>商户号：{merchantId}</p>
          <p>待核验（PENDING）</p>
          <Link to={MANAGE_PRODUCTS_PATH}>去上架商品</Link>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)}>
          填写入驻资料
        </button>
      )}
      {feedback ? (
        <p role="alert" data-testid="onboard-feedback">
          {feedback}
        </p>
      ) : null}
      <Drawer open={open} onClose={() => setOpen(false)} title="商户入驻" width={520} testId="onboard-drawer">
        <form onSubmit={(event) => void handleSubmit(event)} data-testid="onboard-form">
          <label htmlFor="onboard-license-no" style={labelStyle}>统一社会信用代码</label>
          <input id="onboard-license-no" aria-label="统一社会信用代码" value={licenseNo} onChange={(e) => setLicenseNo(e.target.value)} style={inputStyle} />
          <label htmlFor="onboard-license-file" style={labelStyle}>营业执照图片</label>
          <input
            id="onboard-license-file"
            aria-label="营业执照图片"
            type="file"
            accept="image/*"
            onChange={(e) => void handleFile(e.target.files?.[0], 'BUSINESS_LICENSE')}
          />
          <input aria-label="营业执照图像对象键" readOnly value={licenseImageKey} placeholder="上传后自动回填" style={inputStyle} />
          <label htmlFor="onboard-permit-file" style={labelStyle}>许可证图片（可选）</label>
          <input
            id="onboard-permit-file"
            aria-label="许可证图片（可选）"
            type="file"
            accept="image/*"
            onChange={(e) => void handleFile(e.target.files?.[0], 'PERMIT')}
          />
          <input aria-label="许可证图像对象键" readOnly value={permitImageKey} placeholder="上传后自动回填" style={inputStyle} />
          <label htmlFor="onboard-legal-person" style={labelStyle}>法定代表人</label>
          <input id="onboard-legal-person" aria-label="法定代表人" value={legalPerson} onChange={(e) => setLegalPerson(e.target.value)} style={inputStyle} />
          <label htmlFor="onboard-category" style={labelStyle}>品类</label>
          <select id="onboard-category" value={category} onChange={(e) => setCategory(e.target.value as (typeof CATEGORIES)[number])} style={inputStyle}>
            {CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <label htmlFor="onboard-scope" style={labelStyle}>经营范围（≤2000字）</label>
          <textarea id="onboard-scope" aria-label="经营范围（≤2000字）" value={scope} maxLength={2000} onChange={(e) => setScope(e.target.value)} style={inputStyle} />
          {feedback ? <p role="alert">{feedback}</p> : null}
          <button type="submit" disabled={uploading !== null || intent.phase === 'submitting'}>
            {intent.phase === 'submitting' ? '提交中…' : '提交入驻申请'}
          </button>
        </form>
      </Drawer>
    </PageLayout>
  )
}

export default ManageOnboardPage
