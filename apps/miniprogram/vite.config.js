import { defineConfig } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'

// 巡页专用（默认关闭）：H5 直连网关是跨域，网关无 CORS 头，浏览器会把 OPTIONS 打回 403。
// 只有显式设置 VITE_MP_AUDIT_PROXY=true 时，dev server 才把 /api 代理到本机网关；
// 生产/常规开发行为不变（仍走 VITE_API_BASE_URL 的绝对地址）。
const auditProxyEnabled = process.env.VITE_MP_AUDIT_PROXY === 'true'

export default defineConfig({
  plugins: [uni()],
  server: auditProxyEnabled
    ? {
        proxy: {
          '/api': {
            target: 'http://127.0.0.1:8081',
            changeOrigin: true,
          },
        },
      }
    : {},
})
