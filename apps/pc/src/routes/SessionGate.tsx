/**
 * 启动引导门(openspec/changes/add-desktop-session-bootstrap design.md D1)。
 *
 * 位置:`Router` 之内、`SessionBridge` 之后、`AppRoutes` 之外。这样安排的理由:
 * - 在 `main.tsx` 里 await 再 render 会拖慢首帧,且拿不到 Router 上下文;
 * - 放进 `RequireAuth` 会让公共路由(登录页)也被卷进引导态;
 * - 放在路由树外层,则引导期间**任何**路由都不渲染,天然满足「未决期间不判未登录」。
 *
 * 只在桌面运行时启用:浏览器直开(`window.desktop` 缺失)一次请求都不发,
 * 行为与变更前完全一致(design.md D2)。
 */
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { renewSession } from '@minsheng/api-client'
import { isRole } from '@minsheng/shared'
import { designTokens } from '@minsheng/ui'
import { isDesktopRuntime } from '../lib/desktopRuntime'
import { clearSessionHint, hasSessionHint, markSessionHint } from '../lib/sessionHint'
import { bootstrapSession, resolveBootstrapLanding } from '../lib/sessionBootstrap'
import { useSessionStore } from '../stores/sessionStore'

type GatePhase = 'booting' | 'ready'

/** 引导期的占位:只给页面底色与最小高度,不出文案、不出 spinner(design.md D7) */
function BootstrapSkeleton() {
  return (
    <div
      data-testid="session-gate-skeleton"
      aria-hidden="true"
      style={{ minHeight: '100vh', background: designTokens.color.bgPage }}
    />
  )
}

export default function SessionGate({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  // 初值同一次求值里定下来:桌面端先渲染骨架,浏览器直接放行(避免首帧闪骨架)
  const [phase, setPhase] = useState<GatePhase>(() => (isDesktopRuntime() ? 'booting' : 'ready'))

  useEffect(() => {
    if (phase !== 'booting') return

    let cancelled = false
    const store = useSessionStore.getState
    store().setBootstrapping(true)

    void bootstrapSession({
      hasCredential: () => hasSessionHint(),
      renew: (options) => renewSession(options),
      restore: (session) => {
        const role = typeof session.role === 'string' && isRole(session.role) ? session.role : null
        store().login({
          token: session.accessToken,
          userId: session.accountId ?? null,
          ...(role === null ? {} : { roles: [role], primaryRole: role }),
        })
      },
      markCredential: () => markSessionHint(),
      clearCredential: () => clearSessionHint(),
    })
      .then((outcome) => {
        if (cancelled) return
        if (outcome === 'expired') {
          // 凭据已被服务端拒绝:清会话(store.logout 也会清提示标记),停留登录页
          store().logout()
          return
        }
        if (outcome !== 'restored') return
        // 只有入口位才按主角色导航;可进入的深链保留原路径(design.md D6)
        const target = resolveBootstrapLanding(location.pathname, store().primaryRole)
        if (target !== null) navigate(target, { replace: true })
      })
      .finally(() => {
        if (cancelled) return
        store().setBootstrapping(false)
        setPhase('ready')
      })

    return () => {
      cancelled = true
    }
  }, [phase, location.pathname, navigate])

  if (phase === 'booting') return <BootstrapSkeleton />

  return <>{children}</>
}
