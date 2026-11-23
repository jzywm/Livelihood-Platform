import { describe, expect, it } from 'vitest'

import { designTokens } from './tokens'

/**
 * 字体族断言(spec 平台前端后台外壳 ·「按钮字体与正文一致」;design D7)。
 *
 * 这里只钉**行为意图**,不把 `tokens.ts` 的整串字族抄成期望值——抄常量等于让实现给自己打分,
 * 栈里混进一个未分发的品牌字体也照样通过。意图有两条:
 * - 应用字体族必须是**系统中文栈**:macOS 的 `PingFang SC` 与 Windows 的 `Microsoft YaHei`
 *   必须在栈内,否则中文会回落到另一套字体(正是 spec 里「回落到其它中文字体」的失败态);
 * - **MUST NOT 声明未分发的字体**:本仓不打包任何 webfont,声明了也只会永久回落到系统字体,
 *   已删除的「普惠体 3.0」即此类声明(D7)。
 */
const sans = designTokens.fontFamily.sans

describe('字体族 · 系统中文栈(D7 不引入 webfont)', () => {
  it('不再声明仓库未分发的普惠体(删除后也不会换个名字重新写回)', () => {
    expect(sans).not.toMatch(/alibaba/i)
    expect(sans).not.toMatch(/puhuiti/i)
  })

  it('中文栈命中两大桌面平台的中文字体,不回落其它中文字体', () => {
    // macOS 与 Windows 各自必有一套:缺一个平台就只剩另一套,中文会跨字体回落。
    expect(sans).toContain('PingFang SC')
    expect(sans).toContain('Microsoft YaHei')
  })

  it('以通用字族收尾,任一平台都解析得出来', () => {
    expect(sans.trim().endsWith('sans-serif')).toBe(true)
  })

  it('栈内不出现需下载的 webfont 形式', () => {
    // 字体族列表里出现 url()/local() 只可能来自 @font-face 转写,本栈不该有。
    expect(sans).not.toMatch(/url\(|local\(/i)
  })
})