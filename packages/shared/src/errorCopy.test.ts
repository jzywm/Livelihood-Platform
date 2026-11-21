import { describe, expect, it } from 'vitest'
import { ERROR_COPY, describeCode, type ErrorTone } from './errorCopy'
import { ErrorCode } from './status'

const TONES: readonly ErrorTone[] = ['success', 'info', 'warning', 'error', 'neutral']

describe('describeCode · 覆盖 27 个 ErrorCode', () => {
  it('ErrorCode 共 27 个取值,表内一条不漏', () => {
    const codes = Object.values(ErrorCode)
    expect(codes).toHaveLength(27)
    expect(Object.keys(ERROR_COPY)).toHaveLength(27)
  })

  it('逐码返回非空标题、动作与合法语气', () => {
    for (const code of Object.values(ErrorCode)) {
      const copy = describeCode(code)
      expect(copy.title.length, `码 ${code} 缺标题`).toBeGreaterThan(0)
      expect(copy.action.length, `码 ${code} 缺动作`).toBeGreaterThan(0)
      expect(TONES, `码 ${code} 语气非法`).toContain(copy.tone)
      expect(ERROR_COPY[code]).toBeDefined()
    }
  })

  it('0 是成功态,不是错误态', () => {
    expect(describeCode(ErrorCode.SUCCESS)).toEqual({
      title: '操作成功',
      action: '查看处理结果',
      tone: 'success',
    })
  })

  it('每个码的动作是用户可执行的一句话,而不是空白或占位', () => {
    for (const code of Object.values(ErrorCode)) {
      expect(describeCode(code).action).not.toBe('')
      expect(describeCode(code).action).not.toContain('TODO')
    }
  })
})

describe('describeCode · 3008 按「处理中」而非失败', () => {
  it('标题为处理中,动作指向查看记录', () => {
    const copy = describeCode(ErrorCode.IDEMPOTENCY_CONFLICT)
    expect(copy.title).toBe('处理中')
    expect(copy.action).toContain('查看记录')
    expect(copy.tone).toBe('info')
  })

  it('文案里不得出现「重试」', () => {
    const copy = describeCode(3008)
    expect(copy.title).not.toContain('重试')
    expect(copy.action).not.toContain('重试')
    expect(copy.detail ?? '').not.toContain('重试')
  })
})

describe('describeCode · 关键码各自可行动', () => {
  it('2003 二次验证 / 2004 限流 / 2002 权限', () => {
    expect(describeCode(ErrorCode.MFA_REQUIRED).action).toContain('验证')
    expect(describeCode(ErrorCode.RATE_LIMITED).action).toContain('等待')
    expect(describeCode(ErrorCode.FORBIDDEN).action).toContain('权限')
  })

  it('3002 实名不匹配 / 5002 依赖超时 / 5003 网关不可用', () => {
    expect(describeCode(ErrorCode.REALNAME_MISMATCH).action).toContain('核对')
    expect(describeCode(ErrorCode.DEPENDENCY_TIMEOUT).action).toContain('稍后')
    expect(describeCode(ErrorCode.GATEWAY_UNAVAILABLE).action).toContain('稍后')
  })

  it('三个码的动作互不相同(不是同一句兜底)', () => {
    const actions = [
      describeCode(ErrorCode.MFA_REQUIRED).action,
      describeCode(ErrorCode.RATE_LIMITED).action,
      describeCode(ErrorCode.FORBIDDEN).action,
      describeCode(ErrorCode.REALNAME_MISMATCH).action,
      describeCode(ErrorCode.DEPENDENCY_TIMEOUT).action,
      describeCode(ErrorCode.GATEWAY_UNAVAILABLE).action,
    ]
    expect(new Set(actions).size).toBe(actions.length)
  })
})

describe('describeCode · 未登记码兜底并保留链路标识', () => {
  it('4290 返回可展示兜底,标题带原始码值', () => {
    const copy = describeCode(4290)
    expect(copy.title).toContain('4290')
    expect(copy.tone).toBe('error')
    expect(copy.action.length).toBeGreaterThan(0)
    expect(copy.detail).toBeTruthy()
  })

  it('traceId 放进 detail,可复制给客服', () => {
    const copy = describeCode(4290, 'trace-abc-123')
    expect(copy.detail).toContain('trace-abc-123')
  })

  it('已登记码给出 traceId 时也携带 detail;不给时保持原样', () => {
    expect(describeCode(ErrorCode.GATEWAY_UNAVAILABLE, 'trace-9').detail).toContain('trace-9')
    expect(describeCode(ErrorCode.GATEWAY_UNAVAILABLE).detail).toBeUndefined()
  })

  it('原型链键不被误判为已登记', () => {
    const copy = describeCode(Number.NaN)
    expect(copy.title).toContain('NaN')
    expect(copy.tone).toBe('error')
  })
})
