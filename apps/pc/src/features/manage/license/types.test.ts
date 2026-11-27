/**
 * 对象键清洗单测(openspec 变更 add-manage-backoffice-pages · 任务 3.1;
 * W2 验收 GAP 2:文件名是不可信输入,对象键必须做白名单清洗)。
 *
 * 固定四件事:
 * - 路径穿越(`../../etc/passwd`)只保留最后一段,结果不含 `..` 与 `/`;
 * - Windows 反斜杠(`a\b.jpg`)同样按目录分隔处理,结果不含 `\`;
 * - 超长文件名(200 字符)被限长,扩展名保留,key 长度不超过 `MAX_IMAGE_KEY_LENGTH`;
 * - 结果只含白名单字符(字母 / 数字 / `.` / `_` / `-`),隐藏文件与前导点被去掉。
 */
import { describe, expect, it } from 'vitest'
import {
  certificateImageKey,
  MAX_FILE_NAME_LENGTH,
  MAX_IMAGE_KEY_LENGTH,
  sanitizeFileName,
} from './types'

const KEY_PREFIX = 'cert/oss/'

/** 取对象键去掉固定前缀后的文件名部分(前缀自身带一个 `/`,不在清洗范围内) */
const keyPayload = (key: string): string => {
  expect(key.startsWith(KEY_PREFIX)).toBe(true)
  return key.slice(KEY_PREFIX.length)
}

/** 造一个指定文件名的 File(内容不参与清洗,占位字节即可) */
const fileOf = (name: string): File => new File([new Blob(['x'])], name, { type: 'image/png' })

/** 所有用例共用的安全断言:无穿越、无分隔符、字符在白名单内、长度受限 */
function expectSafeKey(key: string): void {
  const payload = keyPayload(key)
  expect(key).not.toContain('..')
  expect(payload).not.toContain('/')
  expect(payload).not.toContain('\\')
  expect(payload).not.toBe('')
  expect(payload).toMatch(/^[A-Za-z0-9._-]+$/)
  expect(key.length).toBeLessThanOrEqual(MAX_IMAGE_KEY_LENGTH)
}

describe('certificateImageKey · 对象键清洗(W2 GAP 2)', () => {
  it('普通文件名原样保留,前缀沿用契约示例形状', () => {
    const key = certificateImageKey(fileOf('license.png'))

    expect(key).toBe('cert/oss/license.png')
    expectSafeKey(key)
  })

  it('路径穿越 ../../etc/passwd:只保留最后一段,不含 .. 与路径分隔符', () => {
    const key = certificateImageKey(fileOf('../../etc/passwd'))

    expect(keyPayload(key)).toBe('passwd')
    expectSafeKey(key)
  })

  it('Windows 反斜杠 a\\b.jpg:按目录分隔处理,不含 \\', () => {
    const key = certificateImageKey(fileOf('a\\b.jpg'))

    expect(keyPayload(key)).toBe('b.jpg')
    expectSafeKey(key)
  })

  it('200 字符超长文件名:文件名与 key 都限长,扩展名保留', () => {
    const longName = `${'a'.repeat(196)}.jpg` // 200 字符
    const fileName = sanitizeFileName(longName)
    const key = certificateImageKey(fileOf(longName))

    expect(longName.length).toBe(200)
    expect(fileName.length).toBeLessThanOrEqual(MAX_FILE_NAME_LENGTH)
    expect(fileName.endsWith('.jpg')).toBe(true)
    expect(key.length).toBeLessThanOrEqual(MAX_IMAGE_KEY_LENGTH)
    expect(key.endsWith('.jpg')).toBe(true)
    expectSafeKey(key)
  })

  it('隐藏文件与前导点被去掉(不残留 . / ..)', () => {
    expect(sanitizeFileName('.env')).toBe('env')
    expect(sanitizeFileName('..hidden.jpg')).toBe('hidden.jpg')
    expect(sanitizeFileName('a..b.jpg')).toBe('a.b.jpg')
    // 全是点 / 空名时回落到固定名,不产生空 key 或 `..`
    expect(sanitizeFileName('..')).toBe('image')
    expect(sanitizeFileName('.')).toBe('image')
    expect(sanitizeFileName('')).toBe('image')
  })

  it('非白名单字符被替换为下划线(空格 / 中文 / 控制字符 / 分隔符)', () => {
    // 先按目录分隔取最后一段「片.jpg」,再逐字符白名单过滤
    expect(sanitizeFileName('证 照\t图/片.jpg')).toBe('_.jpg')
    expectSafeKey(certificateImageKey(fileOf('证照图 片.jpg')))
  })
})