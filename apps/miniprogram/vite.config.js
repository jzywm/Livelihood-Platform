import { defineConfig } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'
import { inlineH5ForFileProtocol } from './build/inlineH5ForFileProtocol.js'

// 巡页专用（默认关闭）：H5 直连网关是跨域，网关无 CORS 头，浏览器会把 OPTIONS 打回 403。
// 只有显式设置 VITE_MP_AUDIT_PROXY=true 时，dev server 才把 /api 代理到本机网关；
// 生产/常规开发行为不变（仍走 VITE_API_BASE_URL 的绝对地址）。
const auditProxyEnabled = process.env.VITE_MP_AUDIT_PROXY === 'true'

/**
 * PRD34 3.1/3.2：uni-app H5 框架默认 CSS 会在首屏约 3 秒后预加载
 * https://cdn.dcloud.net.cn/img/shadow-grey.png（导航栏阴影预热）。
 * 完全离线打开时该外部请求必然失败；按 DCloud 官方答复
 * （ask.dcloud.net.cn/article/41382）仅在 H5 构建产物注入
 * `body::after{content:none!important}`，关闭这个隐藏的预热伪元素。
 * 只作用于 H5 构建，不改业务源码；小程序构建不经过 index.html，不受影响。
 */
const disableUniH5ShadowPreload = () => ({
  name: 'disable-uni-h5-shadow-preload',
  apply: 'build',
  transformIndexHtml(html) {
    if (process.env.UNI_PLATFORM !== 'h5') return html
    return {
      html,
      tags: [
        {
          tag: 'style',
          attrs: { 'data-offline': 'disable-uni-shadow-preload' },
          children: 'body::after{content:none !important}',
          injectTo: 'head',
        },
      ],
    }
  },
})

export default defineConfig({
  base: './',
  plugins: [uni(), disableUniH5ShadowPreload(), inlineH5ForFileProtocol()],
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
