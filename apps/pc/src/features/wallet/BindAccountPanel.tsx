/**
 * 绑定收款账户(ACC `POST /acc/wallet/bind`)—— 幂等意图层的真实接口接线示例
 * (openspec/changes/add-frontend-utils tasks 3.9)。
 *
 * 口径说明:
 * - 走后端契约里的真实路径与真实请求层(`request`),键由 `useIntentKey` 给出;
 * - 本仓库当前没有钱包业务页,也没有可用的 ACC 运行实例,所以本组件先作为「页面级接线样板」:
 *   表单 → 意图键 → request(Idempotency-Key) → 四态/未知态提示;
 * - 生产页面接入时应把 `recordsHref` 换成本业务自己的记录路由,并按需补表单校验与成功跳转。
 */
import { useState } from 'react'
import { request } from '@minsheng/api-client'
import { useIntentKey } from '../../hooks/useIntentKey'
import { SubmitOutcome } from '../../components/SubmitOutcome'

/** 契约 BindRequest.channel 的取值之一(services/acc/docs/openapi.yaml) */
const CHANNEL = 'ALIPAY'

export function BindAccountPanel() {
  const [payeeAccount, setPayeeAccount] = useState('')
  const payload = { channel: CHANNEL, payeeAccount: payeeAccount.trim() }

  const { phase, error, submit, acknowledgeMissing } = useIntentKey({
    intent: 'acc.bind',
    payload,
    submit: ({ key }) =>
      request('/acc/wallet/bind', {
        method: 'POST',
        body: payload,
        idempotencyKey: key,
      }),
  })

  return (
    <section aria-label="绑定收款账户">
      <label htmlFor="payeeAccount">收款账号</label>
      <input
        id="payeeAccount"
        aria-label="收款账号"
        value={payeeAccount}
        onChange={(event) => setPayeeAccount(event.target.value)}
        autoComplete="off"
      />

      <SubmitOutcome
        phase={phase}
        error={error}
        recordsHref="/manage/wallet"
        submitLabel="绑定"
        submitDisabled={payload.payeeAccount === ''}
        onSubmit={() => {
          void submit()
        }}
        onAcknowledgeMissing={acknowledgeMissing}
      />
    </section>
  )
}

export default BindAccountPanel
