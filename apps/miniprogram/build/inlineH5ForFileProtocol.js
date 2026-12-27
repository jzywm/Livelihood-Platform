/**
 * PRD34 3.2 / AC-04：让 H5 产物在 Chrome 默认安全策略下用 file:// 双击可渲染。
 *
 * 背景：uni-app H5 默认产物是 `<script type="module" crossorigin src="./assets/...">`
 * 加多个按页拆分的 ES module chunk；Chrome 在 file:// 下会按 CorsDisabledScheme
 * 拦截这些跨源模块/样式请求，导致白屏。
 *
 * 处理：
 * 1. 仅在 H5 构建生效；关闭 CSS 拆分与 modulepreload，把动态导入合并进单入口，
 *    并以 IIFE 输出（不依赖 ES module 的外部加载）。
 * 2. 在产物阶段把入口 JS 与所有样式内联进 index.html，移除对 ./assets/* 的
 *    script/link 引用及 crossorigin/type="module" 属性，最终只产出单个
 *    index.html（所有静态资源都在文件内，无需任何 file:// 子资源请求）。
 *
 * 不改业务源码语义；小程序构建不会进入该分支。
 */
export function inlineH5ForFileProtocol() {
  const isH5Build = process.env.UNI_PLATFORM === 'h5'

  return {
    name: 'inline-h5-for-file-protocol',
    apply: 'build',
    enforce: 'post',
    config() {
      if (!isH5Build) return null
      return {
        build: {
          modulePreload: false,
          cssCodeSplit: false,
          // 产物中若有图片/字体等静态资源，尽量内联为 data: URL
          assetsInlineLimit: 100 * 1024 * 1024,
          rollupOptions: {
            output: {
              // IIFE 单入口，不生成跨文件 import/export；配合 inlineDynamicImports
              format: 'iife',
              inlineDynamicImports: true,
              manualChunks: undefined,
            },
          },
        },
      }
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        if (!isH5Build) return
        const context = this
        const htmlAsset = bundle['index.html']
        if (!htmlAsset || htmlAsset.type !== 'asset') {
          context.error('inline-h5-file-protocol: 未找到 index.html 产物')
        }
        let html = String(htmlAsset.source)
        const inlinedFiles = []

        const takeAsset = (ref, expectedType) => {
          const key = String(ref).replace(/^\.\//, '')
          const file = bundle[key]
          if (!file || file.type !== expectedType) {
            context.error(`inline-h5-file-protocol: 未找到可内联资源 ${ref}`)
          }
          inlinedFiles.push(key)
          return file
        }

        // 1) 内联入口脚本：替换 <script type="module" ... src="..."></script>
        // 注意：原 <script type="module"> 会延迟到 DOM 解析后执行；改成普通内联脚本后，
        // 若仍留在 <head> 会在 #app 解析出来之前执行，Vue mount("#app") 会找不到挂载点。
        // 因此先移除占位，最后统一放到 </body> 前，等价于原 module 脚本的执行时机。
        const inlineAppScripts = []
        html = html.replace(/<script\b([^>]*)\bsrc="([^"]+)"([^>]*)><\/script>/g, (match, before, src, after) => {
          const attrs = `${before} ${after}`
          if (!/\btype="module"/.test(attrs)) return match
          const chunk = takeAsset(src, 'chunk')
          const code = String(chunk.code)
          if (/<\/script/i.test(code)) {
            context.error(`inline-h5-file-protocol: 脚本含 </script 序列，无法安全内联 ${src}`)
          }
          inlineAppScripts.push(`<script>\n${code}\n</script>`)
          return ''
        })

        // 2) 内联样式：uni-app 注入的 uni.css 与入口 CSS 都替换为 <style>
        html = html.replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/g, (match) => {
          const href = /\bhref="([^"]+)"/.exec(match)?.[1]
          if (!href) return match
          const asset = takeAsset(href, 'asset')
          const css = String(asset.source)
          if (/<\/style/i.test(css)) {
            context.error(`inline-h5-file-protocol: 样式含 </style 序列，无法安全内联 ${href}`)
          }
          return `<style>\n${css}\n</style>`
        })

        // 3) 清理可能残留的 modulepreload / crossorigin / 外部资源引用
        html = html.replace(/<link\b[^>]*\brel="modulepreload"[^>]*>\s*/g, '')
        html = html.replace(/\s+crossorigin(?:="[^"]*")?/g, '')
        if (inlineAppScripts.length > 0) {
          if (!/<\/body>/i.test(html)) {
            context.error('inline-h5-file-protocol: index.html 缺少 </body>，无法放置内联入口脚本')
          }
          // 必须用函数替换：内联脚本里含 $&、$`、$' 等序列，
          // 直接传字符串会被 String.replace 当作替换模式展开，破坏脚本内容。
          html = html.replace(
            /<\/body>/i,
            () => `${inlineAppScripts.join('\n')}\n  </body>`,
          )
        }

        if (/\btype="module"/.test(html)) {
          context.error('inline-h5-file-protocol: index.html 仍残留 type="module"')
        }
        if (/<(?:script|link)\b[^>]*(?:src|href)="(?:\.\/)?assets\//.test(html)) {
          context.error('inline-h5-file-protocol: index.html 仍引用 assets/ 外部资源')
        }

        for (const key of inlinedFiles) delete bundle[key]

        // 4) 确认没有未内联的 js/css 产物（图片/字体已由 assetsInlineLimit 内联）
        const leftovers = Object.keys(bundle).filter(
          (key) => key !== 'index.html' && /\.(?:js|css)$/i.test(key),
        )
        if (leftovers.length > 0) {
          context.error(`inline-h5-file-protocol: 仍有未内联的 js/css 产物：${leftovers.join(', ')}`)
        }

        htmlAsset.source = html
      },
    },
  }
}
