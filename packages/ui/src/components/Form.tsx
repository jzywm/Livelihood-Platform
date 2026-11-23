import { Form as AntdForm } from 'antd'
import type { FormInstance, FormProps as AntdFormProps } from 'antd'
import type { ReactNode } from 'react'

/**
 * Form(tasks 3.1 / spec「写操作携带幂等键」/ design.md D5)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:除 `children` / `onFinish` 之外的 antd Form 属性原样透传给 `<AntdForm>`
 *   (`initialValues` / `layout` / `form` / `rules` / `onFinishFailed` 等),复合能力
 *   `Item` / `List` / `ErrorList` / `useForm` / `useWatch` 继续以 `Form.*` 提供,页面无需直连 antd;
 * - 收窄:`children` 只收 `ReactNode`(渲染函数式用法不在本期范围);`onFinish` 的第二参数
 *   改收 `FormSubmitContext`(携带意图键),且提交时要求调用方提供 `intentKey`;
 * - 断言:见 `Form.test.tsx`——「开发态缺键抛错…」「有键提交被接受…」「重复提交复用同一键…」。
 *
 * **资金类红线**(spec「写操作携带幂等键」):本能力只服务于契约声明 `Idempotency-Key` 的写接口,
 * 重复提交 MUST NOT 产生第二份业务效果——服务端按同一把键回放首次结果(3008 幂等返回)。
 * 因此意图键 MUST 由调用方的意图层(`apps/pc/src/hooks/useIntentKey`)给出,本组件 MUST NOT
 * 生成兜底键、MUST NOT 在每次提交换新键:那会把资金类写成第二笔。
 */

/** 提交上下文:意图键原样来自调用方,Form 只转交,不改写、不补键 */
export interface FormSubmitContext {
  /**
   * 写接口的幂等键。调用方把它交给 `request(path, { method, body, idempotencyKey })`
   * (或端点函数第二参数 `{ idempotencyKey }`),由传输层落成 `Idempotency-Key` 请求头。
   */
  readonly intentKey: string
}

/** 提交回调签名:只有拿到意图键才会被调用 */
export type FormFinish<Values> = (values: Values, context: FormSubmitContext) => void

export type FormProps<Values = Record<string, unknown>> = Omit<
  AntdFormProps<Values>,
  'children' | 'onFinish'
> & {
  /**
   * 子节点只收 ReactNode:antd 的 Form 把 children 同时声明为 PropsWithChildren 与 RenderProps,
   * 两者交叉不可赋值;这里显式收窄为节点,渲染函数式用法不在本期范围内。
   */
  readonly children?: ReactNode
  /** 意图键:必须来自意图层(`useIntentKey`);提交时缺键直接失败,不补键 */
  readonly intentKey?: string
  /** 提交回调:第一参数是表单值,第二参数携带本次提交的意图键 */
  readonly onFinish?: FormFinish<Values>
}

/**
 * 提交前的意图键守卫(tasks 3.1,spec Scenario「缺键在开发态显式失败」)。
 *
 * - 有键:原样返回(不 trim、不改写——改写会让服务端把重试认成新意图);
 * - 缺键:直接抛错并提示经意图层提交,本次提交不进行。
 *
 * 抛错不会白屏:antd 的 `rc-field-form` 在 `submit()` 内 `try { onFinish(values) } catch (err) {
 * console.error(err) }`(rc-field-form 2.7.1 `lib/useForm.js:865-883`),因此错误进控制台、
 * 提交被中止,页面与控制台之外的状态都不变。这里不做「生产态静默放行」的降级:
 * 放行等于让写请求不带键发出,违背「MUST NOT 静默补键」,比显式失败更危险。
 */
export function resolveIntentKey(intentKey: string | undefined): string {
  if (intentKey !== undefined && intentKey.trim() !== '') return intentKey
  throw new Error(
    '[minsheng/ui] Form 提交缺少意图键:契约声明 Idempotency-Key 的写接口必须经意图层(useIntentKey)给键,组件内不得生成兜底键',
  )
}

function FormBase<Values = Record<string, unknown>>({
  layout = 'vertical',
  children,
  intentKey,
  onFinish,
  ...rest
}: FormProps<Values>) {
  const handleFinish =
    onFinish === undefined
      ? undefined
      : (values: Values) => {
          // 缺键在守卫里抛错:提交中止,onFinish 不会被调用,也绝不补键
          const key = resolveIntentKey(intentKey)
          onFinish(values, { intentKey: key })
        }

  return (
    <AntdForm layout={layout} {...rest} onFinish={handleFinish}>
      {children}
    </AntdForm>
  )
}

/**
 * 表单二次封装(03 §2.2:统一校验、必填标注一致;D5:写操作强制经意图层)。
 * 竖排为缺省;保留 Item / List / useForm / useWatch 复合能力,页面因此无需直连 antd。
 */
export const Form = Object.assign(FormBase, {
  Item: AntdForm.Item,
  List: AntdForm.List,
  ErrorList: AntdForm.ErrorList,
  useForm: AntdForm.useForm,
  useWatch: AntdForm.useWatch,
})

export type { FormInstance }
