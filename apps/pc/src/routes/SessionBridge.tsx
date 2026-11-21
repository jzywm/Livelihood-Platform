/**
 * 会话桥:把「shared auth 持有的令牌」接到统一数据访问层,并把「会话失效」接回登录页。
 *
 * 为什么需要本组件(任务 3.1 的端到端前提,主会话 2026-11-17 裁决):
 * - `@minsheng/api-client` 的鉴权头来源是 `setAuthTokenProvider` 注入的,默认实现返回 null;
 *   `apps/pc` 此前**从未注册**该 provider(grep 全仓仅 api-client 自测调用),后果是包括
 *   `/acc/me` 在内的所有请求都不带 `Authorization: Bearer`,真实接口一律 401。
 * - 同理 `setSessionExpiredHandler` 默认是空操作:换发失败只会静默,既不清理会话也不回登录页。
 * 二者都属「根装配」职责,故收在本组件里、挂在路由内(需要 `useNavigate`),而非散落到页面。
 *
 * 边界与纪律:
 * - 令牌的事实源仍是 `@minsheng/shared` 的 auth(内存态),本组件只做**读取转发**,
 *   不复制、不落浏览器可读存储(`apps/docs/06-安全与合规约束.md` §2);
 * - 失效处理只做两件事:清会话(shared + store 一处编排)+ 回登录页并携带来路;
 *   不在此重试、不在此弹窗(`platform-frontend-engineering`「换发失败不重试」);
 * - 卸载时把两个注入点还原为安全默认值,避免测试之间串味(每个用例注入独立实例)。
 */
import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { getToken } from '@minsheng/shared'
import { setAuthTokenProvider, setSessionExpiredHandler } from '@minsheng/api-client'
import { useSessionStore } from '../stores/sessionStore'
import { LOGIN_PATH } from './paths'

export function SessionBridge() {
  const navigate = useNavigate()

  useEffect(() => {
    // 鉴权头来源:每次请求现取,刷新后的新令牌由 api-client 内部优先使用
    setAuthTokenProvider(() => getToken())

    // 会话失效:清会话并回登录页(携带来路,登录后可回到原页面)
    setSessionExpiredHandler(() => {
      useSessionStore.getState().logout()
      navigate(LOGIN_PATH, { replace: true, state: { from: window.location.pathname } })
    })

    return () => {
      setAuthTokenProvider(() => null)
      setSessionExpiredHandler(() => {})
    }
  }, [navigate])

  // 纯装配组件:不渲染任何 DOM
  return null
}

export default SessionBridge