import { Form as AntdForm } from 'antd'
import type { FormInstance, FormProps as AntdFormProps } from 'antd'
import type { ReactNode } from 'react'

/** 表单值类型与 antd 同源;页面用本类型标注 `Values`,不直连 antd */
export type FormProps<Values = Record<string, unknown>> = AntdFormProps<Values>

export type { FormInstance }

/**
 * 子节点只收 ReactNode:antd 的 Form 把 children 同时声明为 PropsWithChildren 与 RenderProps,
 * 两者交叉不可赋值;这里显式收窄为节点,渲染函数式用法不在本期范围内。
 */
type FormBaseProps = Omit<AntdFormProps, 'children'> & { children?: ReactNode }

function FormBase({ layout = 'vertical', children, ...rest }: FormBaseProps) {
  return (
    <AntdForm layout={layout} {...rest}>
      {children}
    </AntdForm>
  )
}

/**
 * 表单二次封装(03 §2.2:统一校验、必填标注一致)。
 * 竖排为缺省;保留 Item / List / useForm / useWatch 复合能力,页面因此无需直连 antd。
 */
export const Form = Object.assign(FormBase, {
  Item: AntdForm.Item,
  List: AntdForm.List,
  ErrorList: AntdForm.ErrorList,
  useForm: AntdForm.useForm,
  useWatch: AntdForm.useWatch,
})
