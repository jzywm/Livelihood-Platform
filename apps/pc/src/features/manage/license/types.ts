/**
 * 证照上传的本地类型与对象键口径(openspec 变更 add-manage-backoffice-pages · 任务 3.1;
 * W2 验收 GAP 2 修复:文件名清洗)。
 *
 * 真实链路里 `OcrRequest.imageKey` 来自「前端 OSS 直传后回传的对象键」,但 `cred` / `aicore`
 * 端点层都没有上传 / 签名端点(见 `data.ts` 文件头与交付 NEEDS)。本组按父 agent 裁决
 * 以「选择文件 → 直接创建 OCR 任务」跑通主链路,对象键按文件名派生**占位值**:
 * - 不改 `OcrRequest` 形状、不臆造上传地址、不自拼 `request()`;
 * - 占位前缀沿用契约示例形状 `cert/oss/…`,后面接**清洗后的文件名**——
 *   文件来自用户选择,是不可信输入,直接拼进对象键会把 `../`、`\`、控制字符等带进请求体,
 *   故本文件是对象键的唯一清洗点(页面不另写一份)。
 *
 * 清洗规则(白名单,只保留可安全放进对象键的字符):
 * 1. 取路径最后一段:去掉目录(含 `../`、`..\`、绝对路径),不允许保留分隔符;
 * 2. 去掉前导点(隐藏文件 / `.`、`..` 残留);
 * 3. 只保留 `A-Z a-z 0-9 . _ -`,其余字符替换为 `_`;
 * 4. 连续点压缩成一个点(因此结果里不可能出现 `..`);
 * 5. 去尾部点,限制文件名长度(保留扩展名),空结果回落到固定名;
 * 6. 最终 key 再按 `MAX_IMAGE_KEY_LENGTH` 截断,长度受限。
 *
 * 接入真实 OSS 直传端点后,只需把 `certificateImageKey` 换成「上传返回值」这一处清洗随之失效,
 * 页面与表单不用改。
 */

/** 已选证照文件:表单与上传条目共用的最小信息(不持有 File 字节,避免把大对象挂在状态里) */
export interface SelectedCertificateFile {
  /** 展示名(文件名),失败后保留 */
  readonly name: string
  /** 提交给 AI-1 的 OSS 对象键占位值(已清洗) */
  readonly imageKey: string
}

/** 占位对象键前缀:形如契约示例 `cert/oss/2026/01/abc123.jpg` 的命名空间 */
const PLACEHOLDER_IMAGE_KEY_PREFIX = 'cert/oss/'

/** 清洗后文件名的最大长度(含扩展名);避免超长文件名把对象键撑爆 */
export const MAX_FILE_NAME_LENGTH = 80

/** 生成的对象键最大长度(前缀 + 文件名;按此上限兜底截断) */
export const MAX_IMAGE_KEY_LENGTH = 128

/** 传输层可接受的对象键字符集:字母 / 数字 / `.` / `_` / `-`(不含路径分隔符) */
const ALLOWED_FILE_NAME_CHAR = /[^A-Za-z0-9._-]/g

/** 路径分隔符(Windows 反斜杠与 POSIX 斜杠都按目录分隔处理) */
const PATH_SEPARATOR = /[\\/]/

/** 空文件名 / 全部被清洗掉时的兜底名(不叫 license,避免与服务端真实对象名混淆) */
const FALLBACK_FILE_NAME = 'image'

/**
 * 把用户选择的文件名清洗成可安全拼进对象键的一段:
 * 去目录、去前导点、白名单过滤、压缩连续点、限长;不含 `..` 与任何分隔符。
 */
export function sanitizeFileName(fileName: string): string {
  // 1. 只取路径最后一段(目录、`../`、绝对路径前缀全部丢弃)
  const segments = fileName.split(PATH_SEPARATOR)
  const baseName = segments[segments.length - 1] ?? ''

  // 2. 去前导点(`.env` → `env`,`..hidden` → `hidden`)
  // 3. 白名单过滤:`/`、`\`、空格、控制字符、非 ASCII 等一律变 `_`
  // 4. 连续点压缩:白名单保留了 `.`,不压缩仍可能留下 `..`
  const sanitized = baseName
    .replace(/^\.+/, '')
    .replace(ALLOWED_FILE_NAME_CHAR, '_')
    .replace(/\.{2,}/g, '.')

  // 5. 去尾部点(`foo.` 不是合法扩展名形态)后限长
  const trimmed = sanitized.replace(/\.+$/, '')
  if (trimmed === '') return FALLBACK_FILE_NAME
  return truncateFileName(trimmed)
}

/** 限长但保留扩展名:超长时截基名而不是把 `.jpg` 截掉 */
function truncateFileName(fileName: string): string {
  if (fileName.length <= MAX_FILE_NAME_LENGTH) return fileName

  const lastDot = fileName.lastIndexOf('.')
  const extension =
    lastDot > 0 && fileName.length - lastDot <= 10 ? fileName.slice(lastDot) : ''
  const baseLength = MAX_FILE_NAME_LENGTH - extension.length
  const base = fileName.slice(0, Math.max(baseLength, 1)).replace(/\.+$/, '')
  return `${base === '' ? FALLBACK_FILE_NAME : base}${extension}`
}

/** 由选择的文件派生占位对象键(文件名先经白名单清洗;真实上传端点接入后替换本函数) */
export function certificateImageKey(file: File): string {
  const fileName = sanitizeFileName(file.name)
  const imageKey = `${PLACEHOLDER_IMAGE_KEY_PREFIX}${fileName}`
  return imageKey.length <= MAX_IMAGE_KEY_LENGTH
    ? imageKey
    : imageKey.slice(0, MAX_IMAGE_KEY_LENGTH)
}