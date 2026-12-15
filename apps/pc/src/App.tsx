import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { queryClient } from './query/client'
import { AppRoutes } from './routes/router'
import SessionGate from './routes/SessionGate'
import { SessionBridge } from './routes/SessionBridge'

export interface AppProps {
  /** 路由容器,测试注入 MemoryRouter 之外的实现 */
  router?: typeof BrowserRouter
  /** 查询客户端:生产用 query/client 的单例,测试注入独立实例避免缓存串味 */
  client?: QueryClient
}

/**
 * 应用外壳:查询客户端 Provider + history 模式的 BrowserRouter + 路由树(AppRoutes)。
 * 查询客户端在应用根挂载一次(design.md D5),组件内只经 useRequestState 消费请求态。
 */
export default function App({ router: Router = BrowserRouter, client = queryClient }: AppProps) {
  return (
    <QueryClientProvider client={client}>
      <Router>
        {/* 会话桥(任务 3.1 前提):把 shared 的令牌注入统一数据访问层、把会话失效接回登录页。
            挂在 Router 内是因为失效处理需要 navigate;组件不渲染 DOM */}
        <SessionBridge />
        {/* 启动引导门(add-desktop-session-bootstrap D1):桌面端重启后先用 Cookie 换发并回填会话,
            未决期间不渲染路由,避免首帧把已登录用户甩到登录页;浏览器直开时直接放行 */}
        <SessionGate>
          <AppRoutes />
        </SessionGate>
      </Router>
    </QueryClientProvider>
  )
}
