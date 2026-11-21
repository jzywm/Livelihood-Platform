import type { ReactNode } from 'react'
import { Modal } from './Modal'
import { devAssert } from './devAssert'

/**
 * 危险操作二次确认(spec「二次确认必须承载影响说明」,tasks 1.7)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:基于本包 Modal(其 maskClosable 已固化 false)的 open/onCancel/onOk/okText/cancelText
 *  四项核心语义;焦点陷阱、Esc 关闭沿用底层(D3);
 * - 收窄:确认按钮固定 danger 语义(03 §2.1 危险操作用 danger);impact 影响说明 MUST 提供,
 *  缺失触发开发期断言(spec 场景「资金类操作确认」要求呈现影响与后果);
 *  submitting 等待期确认按钮 disabled+loading(03 §7「请求中禁用,防重复提交」);
 * - 断言:「缺影响说明时开发期断言失败」「点击遮罩不触发确认」「等待期二次点击不产生第二次回调」
 *  (DangerConfirm.test.tsx)。
 */

export interface DangerConfirmProps {
  /** 受控开合 */
  open: boolean
  /** 标题=动作(03 §2.4:弹窗标题用真实动作词) */
  title: ReactNode
  /**
   * 影响说明(MUST):资金/信用/不可不可逆操作必须说明后果,如「确认后立即出款,不可撤销」。
   * 运行时缺失触发开发期断言(类型上必填,防 JS 侧漏传)。
   */
  impact: ReactNode
  /** 点击确认(执行动作) */
  onConfirm: () => void
  /** 取消 / Esc / 关闭按钮 */
  onCancel: () => void
  /** 确认按钮文案,缺省「确认执行」 */
  confirmText?: string
  /** 取消按钮文案,缺省「取消」 */
  cancelText?: string
  /** 等待期(请求已发出):确认按钮 disabled+loading,阻止重复提交 */
  submitting?: boolean
  /** 断言定位标识 */
  testId?: string
}

export function DangerConfirm({
  open,
  title,
  impact,
  onConfirm,
  onCancel,
  confirmText = '确认执行',
  cancelText = '取消',
  submitting = false,
  testId = 'danger-confirm',
}: DangerConfirmProps) {
  devAssert(
    impact !== undefined && impact !== null,
    'DangerConfirm.impact 必填:资金/信用/不可逆操作必须说明影响与后果(spec「二次确认必须承载影响说明」),缺失即声明违规',
  )

  return (
    <Modal
      open={open}
      title={title}
      onOk={onConfirm}
      onCancel={onCancel}
      okText={confirmText}
      cancelText={cancelText}
      okButtonProps={{ danger: true, loading: submitting, disabled: submitting }}
    >
      <div data-testid={`${testId}-impact`}>{impact}</div>
    </Modal>
  )
}

export default DangerConfirm
