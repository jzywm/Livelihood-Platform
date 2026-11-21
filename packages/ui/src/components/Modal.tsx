import { Modal as AntdModal } from 'antd'
import type { ModalProps as AntdModalProps } from 'antd'

export type ModalProps = AntdModalProps

/**
 * 弹窗二次封装(03 §2.4:标题=动作、内容=影响说明)。
 * 缺省不点遮罩关闭,避免资金 / 不可逆操作误触;Esc 仍可关闭(antd keyboard 默认 true,03 §6 键盘可达)。
 */
export function Modal({
  okText = '确定',
  cancelText = '取消',
  maskClosable = false,
  ...rest
}: ModalProps) {
  return <AntdModal {...rest} okText={okText} cancelText={cancelText} maskClosable={maskClosable} />
}
