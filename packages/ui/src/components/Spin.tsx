import { Spin as AntdSpin } from 'antd'
import type { SpinProps as AntdSpinProps } from 'antd'
import type { ReactNode } from 'react'

const DEFAULT_TIP = '加载中'

export interface SpinProps extends Omit<AntdSpinProps, 'tip'> {
  /** 加载提示文案,缺省「加载中」(03 §4 加载态:不闪白屏) */
  tip?: ReactNode
}

/** 加载二次封装:无子元素时给 role=status 的可播报文案,包裹子元素时按 AntD 嵌套态渲染 */
export function Spin({ tip, children, ...rest }: SpinProps) {
  const text = tip ?? DEFAULT_TIP
  if (children) {
    return (
      <AntdSpin {...rest} tip={text}>
        {children}
      </AntdSpin>
    )
  }
  return (
    <div role="status" aria-live="polite">
      <AntdSpin {...rest} />
      <span>{text}</span>
    </div>
  )
}
