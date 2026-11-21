/**
 * 从 src/tokens/tokens.ts 生成本包唯一的 CSS 变量载体 src/tokens/tokens.css。
 *
 * 为什么生成而不是手写:字体族 / 行高 / 阴影三组与圆角两档(tag / overlay)已于 2026-11-19
 * 按 UI设计规范.md 落地,仅「动效细化 / 图标风格 / 命名体系」仍待裁定;
 * 主色已于 2026-11-17 裁定为 #2E6BE6(依据 apps/docs/UI设计规范.md:43 与原型 :19)。
 * 本变更只把数值收敛到 tokens.ts 一处;tokens.css 由本脚本产出,「改一处、两处同步」因此是机器可证的,
 * 而不是靠人同步两个文件。
 *
 * 可重复执行:同一份 tokens.ts 产出同样字节(无时间戳、无随机量、字段顺序固定),脚本末尾打印 sha256。
 * 用法:pnpm --filter @minsheng/ui gen:tokens
 */
import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { designTokens } from '../src/tokens/tokens.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const outFile = path.join(here, '..', 'src', 'tokens', 'tokens.css')

/** camelCase -> kebab-case,对应 02 §0 的命名约定(`--color-primary-hover`、`--font-size-2xl`) */
function kebab(key) {
  return key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)
}

function block(varPrefix, entries) {
  return Object.entries(entries)
    .map(([key, value]) => `  --${varPrefix}-${kebab(key)}: ${value};`)
    .join('\n')
}

const groups = [
  ['color', '§1 色彩(02:18-48)', designTokens.color],
  ['font-size', '§2.2 字号阶梯(02:69-77)', designTokens.fontSize],
  ['font-family', '§3.1 字体族(UI设计规范.md:121-127)', designTokens.fontFamily],
  ['line-height', '§3.2 行高 · 与字号成对(UI设计规范.md:131-142)', designTokens.lineHeight],
  ['space', '§3 间距 · 8pt 栅格(02:94-102)', designTokens.space],
  ['radius', '§4 圆角(02:111-114)', designTokens.radius],
  ['shadow', '§4.1 三级阴影 e1/e2/e3(UI设计规范.md:164)', designTokens.shadow],
  ['motion', '§6 动效(02:126-130)· shimmer 归属待裁定', designTokens.motion],
]

const body = groups
  .map(([varPrefix, title, entries]) => `  /* ${title} */\n${block(varPrefix, entries)}`)
  .join('\n\n')

const css = `/*
 * 自动生成,禁止手改:pnpm --filter @minsheng/ui gen:tokens
 * 来源:packages/ui/src/tokens/tokens.ts(设计令牌唯一载体)
 * 主色已于 2026-11-17 裁定为 #2E6BE6(依据 apps/docs/UI设计规范.md:43 与原型 :19)。
 * 字体族 / 行高 / 阴影三组与圆角两档(tag / overlay)已于 2026-11-19 按 UI设计规范.md 落地;
 * 仅「动效细化 / 图标风格 / 命名体系」仍待裁定 —— 见 apps/docs/02-设计令牌.md。
 * 本文件只承载数值、不裁定冲突。
 */

:root {
${body}
}
`

await writeFile(outFile, css, 'utf8')
const sha256 = createHash('sha256').update(css).digest('hex')
console.log(`tokens.css 已生成 ${path.relative(process.cwd(), outFile)}`)
console.log(`sha256=${sha256} bytes=${Buffer.byteLength(css)} groups=${groups.length}`)
