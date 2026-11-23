/**
 * 设计令牌唯一载体(PC / Electron)。
 *
 * 主色已于 2026-11-17 裁定为 `#2E6BE6`(依据 `apps/docs/UI设计规范.md:43` 与原型
 * `apps/docs/原型/找好店-S01-四态原型.html:19`;用户裁定),规范文档与唯一载体同步留痕;
 * 字体族 / 行高 / 阴影三组与圆角两档(`tag` / `overlay`)已于 2026-11-19 按 `UI设计规范.md` 落地;
 * 仅「动效细化 / 图标风格 / 命名体系」仍待裁定。
 * 本文件只承载数值:把散落多处的数值收敛到这一处,冲突从「多处待改」变成「一处待改」。
 *
 * 单一来源:数值只写在本文件;`tokens.css` 由本文件生成(`pnpm --filter @minsheng/ui gen:tokens`,
 * 脚本 `scripts/gen-tokens.mjs`,生成物入库、禁止手改)。页面与组件一律经语义令牌取值,MUST NOT
 * 硬编码色值(spec 平台前端工程 ·「组件库与主题的唯一入口」)。
 *
 * 落地机制:`apps/docs/02-设计令牌.md:134` —— AntD 5 经 ConfigProvider 的 `token` 映射到同一批令牌,
 * 映射表见下方 `antdTheme`;唯一的注入点是 `src/index.tsx` 的 `UiThemeProvider`。
 *
 * 取值来源(逐行对照 `apps/docs/02-设计令牌.md`):
 * - 色彩:`:18-23` 品牌色、`:29-32` 语义色、`:40-48` 中性色
 * - 字号:`:69-77`(§2.2 字号阶梯)
 * - 间距:`:94-102`(§3 8pt 栅格)
 * - 圆角:`:111-114`(§4)
 *
 * 字体族 / 行高 / 阴影三组按 D1「取值一律采用 `UI设计规范.md` 已定档值」补入,取值来源改成
 * 规范原文而不是 02 的转写(02 本身以规范为参照):
 * - 字体族:`UI设计规范.md` §3.1(`:121-127`)
 * - 行高:`UI设计规范.md` §3.2 字号层级(`:131-142`),与 `fontSize` 成对承载(D2)
 * - 阴影:`UI设计规范.md` §4.1(`:161-165`)的 e1/e2/e3 原值
 * - 圆角 tag/overlay:同上 §4.1 圆角行(D4,只补语义档,不动既有 sm/md/lg/full)
 *
 * 仍未承载:图标 §5(本变更由 `Icon` 组件另立,不进数值令牌)、动效中循环动效(shimmer)的归属
 * 仍待裁定(见 `motion` 组)。
 */
import type { ThemeConfig } from 'antd'

export const designTokens = {
  /**
   * §1 色彩 —— 语义层优先,禁止在业务代码里写具体色值(02:10)
   *
   * 中性档借用口径(不新增数值):「已取消 / 已关闭 / 草稿 / 未登记枚举」这类中性语义不新造灰,
   * 文字取 `textTertiary`、浅底取 `divider`(依据 `apps/docs/UI设计规范.md:70`、`:67`;
   * 口径见 02:53「文字层级最多三档……不新造灰色」与 03:48-49 的六档状态语义)。
   * 是否新增独立语义中性色(`--color-neutral` / `--color-neutral-bg`)待裁定。
   */
  color: {
    /**
     * 主色·民生蓝,主按钮 / 链接 / 选中。已裁定 2026-11-17 取 `#2E6BE6`
     * (依据 `apps/docs/UI设计规范.md:43` 与原型 `:19`;用户裁定),02:18 已同步。
     */
    primary: '#2E6BE6',
    /** 主色悬停(02:19) */
    primaryHover: '#356FE6',
    /** 主色按下(02:20) */
    primaryActive: '#14479F',
    /** 主色浅底,选中背景 / 标签底(02:21) */
    primaryBg: '#EAF1FC',
    /** 辅色·暖橙,CTA / 惠民标签 / 强调(02:22) */
    accent: '#FF7A1E',
    /** 辅色浅底(02:23) */
    accentBg: '#FFF0E5',
    /** 成功 / 通过 / 到账(02:29) */
    success: '#16A34A',
    /** 预警 / 临期 / 待处理(02:30) */
    warning: '#D97706',
    /** 失败 / 拒绝 / 违规(02:31) */
    error: '#DC2626',
    /** 提示 / 信息(02:32) */
    info: '#0EA5E9',
    /** 成功浅底,状态标签「浅底 + 深字」的底色(UI设计规范.md:80) */
    successBg: '#E8F7F0',
    /** 警告浅底(UI设计规范.md:81) */
    warningBg: '#FEF4E6',
    /** 危险 / 错误浅底(UI设计规范.md:82) */
    errorBg: '#FDEBEC',
    /** 信息浅底(UI设计规范.md:83) */
    infoBg: '#EEF3FE',
    /** 主文字(02:40) */
    text: '#1F2329',
    /** 次要文字(02:41) */
    textSecondary: '#4B5563',
    /** 辅助 / 占位(02:42) */
    textTertiary: '#8B93A1',
    /** 禁用文字(02:43) */
    textDisabled: '#C2C7CE',
    /** 常规边框(02:44) */
    border: '#E5E7EB',
    /** 分割线(02:45) */
    divider: '#EDF0F3',
    /** 页面底(02:46) */
    bgPage: '#F5F6F8',
    /** 卡片 / 容器底(02:47) */
    bgContainer: '#FFFFFF',
    /** 主色上的文字(02:48) */
    textOnPrimary: '#FFFFFF',
  },
  /** §2.2 字号阶梯(02:69-77) */
  fontSize: {
    xs: '12px',
    sm: '13px',
    md: '14px',
    lg: '16px',
    xl: '18px',
    '2xl': '20px',
    '3xl': '24px',
    '4xl': '28px',
    '5xl': '32px',
  },
  /**
   * §3.1 字体族(`UI设计规范.md:121-127`,D3;字体声明按 D7 改为系统中文栈)。分两栈是因为优先序不同:
   * 中文要先命中系统已装的中文字体,数字要先命中 Inter —— 合成一组必有一方错。
   * 通用的 `sans-serif` 兜底不是新取值,是 CSS 家族关键字的必要收尾。
   */
  fontFamily: {
    /**
     * 中文栈:只用系统已装字族(macOS `PingFang SC` / Windows `Microsoft YaHei` /
     * Linux 思源黑体 `Source Han Sans SC`),不引入 webfont(D7)。
     * 此前的「普惠体 3.0」声明在本仓没有任何分发文件,声明只会永久回落到系统字体,
     * 故删除(design D7);`system-ui` / `-apple-system` 作为平台默认界面字族放在最前。
     */
    sans: '-apple-system, system-ui, "PingFang SC", "Microsoft YaHei", "Source Han Sans SC", sans-serif',
    /**
     * 西文/数字栈:Inter → system-ui / -apple-system。
     * 金额/分数/流水按规范 §3.4 另加 `font-variant-numeric: tabular-nums`(等宽数字),
     * 该属性是排版行为而非字体族取值,故不塞进本字符串。
     */
    numeric: 'Inter, system-ui, -apple-system, sans-serif',
  },
  /**
   * §3.2 行高(`UI设计规范.md:131-142`,D2)。规范是「字号/行高」成对口径,
   * 单一基础值 + 倍率表达不了 18/26 这类关系,故逐档承载。
   * 与 `fontSize` 的配对同 `apps/docs/02-设计令牌.md` §2.3:
   * display = `3xl` 24/32、h1 = `2xl` 20/28、h2 = `xl` 18/26、h3 = `lg` 16/24、
   * body = `md` 14/22、bodySmall = `sm` 13/20。
   */
  lineHeight: {
    display: '32px',
    h1: '28px',
    h2: '26px',
    h3: '24px',
    body: '22px',
    bodySmall: '20px',
  },
  /** §3 间距,8pt 栅格且一律 4 的倍数(02:94-102) */
  space: {
    '1': '4px',
    '2': '8px',
    '3': '12px',
    '4': '16px',
    '5': '20px',
    '6': '24px',
    '8': '32px',
    '10': '40px',
    '12': '48px',
  },
  /**
   * §4 圆角(02:111-114)。既有四档为卡片/按钮已用口径,D4 不删不改;
   * 规范 §4.1 另需的两档按**语义**补入(不新增 `xs`/`xl` 数值档,避免 6 与 4 的档位语义不清)。
   */
  radius: {
    sm: '4px',
    md: '8px',
    lg: '12px',
    /** 标签 / 徽标(`UI设计规范.md:163`) */
    tag: '6px',
    /** 对话框 / 抽屉(`UI设计规范.md:163`) */
    overlay: '16px',
    full: '999px',
  },
  /**
   * §4.1 三级阴影(`UI设计规范.md:164`,D4)。命名沿用规范的 e1/e2/e3,可与文档逐字对照;
   * e3 仅用于抽屉/对话框/悬浮层。数值为规范原文,未做归一化改写。
   */
  shadow: {
    /** 卡片默认档 */
    e1: '0 1px 3px rgba(17,26,42,.06)',
    /** 卡片 hover / 轻浮层 */
    e2: '0 4px 12px rgba(17,26,42,.10)',
    /** 抽屉 / 对话框 / 悬浮层 */
    e3: '0 8px 24px rgba(17,26,42,.14)',
  },
  /**
   * §6 动效(02:126-130)。§6 原文只写「过渡 150~250ms」与「骨架屏/加载」允许项,
   * 由本组承载两类不同性质的时长:一次性过渡与循环动画(见 `shimmerDuration`)。
   */
  motion: {
    /**
     * 骨架 shimmer 循环时长,取原型实测 `animation:skShine 1.3s infinite`
     * (apps/docs/原型/找好店-S01-四态原型.html:230)。
     * 待裁定:shimmer 为循环动效,归属 apps/docs/02-设计令牌.md §6 待裁定
     * —— §6 现只覆盖过渡时长,循环动画是否登记进 §6 未定,故先只在本文件承载。
     */
    shimmerDuration: '1.3s',
    /** 过渡快档,取 §6「过渡 150~250ms」区间下端(02:127) */
    durationFast: '150ms',
    /** 过渡常档,取 §6「过渡 150~250ms」区间内的 240ms(02:127) */
    durationBase: '240ms',
  },
} as const

/** 令牌值形如 `14px`,AntD 的 token 要纯数字,故统一在此处取整数(不在组件里散写数字) */
function px(value: string): number {
  return Number.parseInt(value, 10)
}

/**
 * `ConfigProvider.token` 映射表(02:134)。
 * 键名取 AntD 5 的 Alias/Map token,值全部来自上面的 `designTokens`,本表不出现任何字面色值。
 */
export const antdTheme: ThemeConfig = {
  token: {
    // 品牌色 / 链接
    colorPrimary: designTokens.color.primary,
    colorPrimaryHover: designTokens.color.primaryHover,
    colorPrimaryActive: designTokens.color.primaryActive,
    colorPrimaryBg: designTokens.color.primaryBg,
    colorLink: designTokens.color.primary,
    colorLinkHover: designTokens.color.primaryHover,
    // 状态语义色(03 §3:同一业务状态三端同色)
    colorSuccess: designTokens.color.success,
    colorWarning: designTokens.color.warning,
    colorError: designTokens.color.error,
    colorInfo: designTokens.color.info,
    // 语义浅底(UI设计规范.md:80-83),供状态标签「浅底 + 深字」使用
    colorSuccessBg: designTokens.color.successBg,
    colorWarningBg: designTokens.color.warningBg,
    colorErrorBg: designTokens.color.errorBg,
    colorInfoBg: designTokens.color.infoBg,
    // 文字 / 边框 / 背景
    colorText: designTokens.color.text,
    colorTextSecondary: designTokens.color.textSecondary,
    colorTextTertiary: designTokens.color.textTertiary,
    colorTextDisabled: designTokens.color.textDisabled,
    colorTextLightSolid: designTokens.color.textOnPrimary,
    colorBorder: designTokens.color.border,
    colorSplit: designTokens.color.divider,
    colorBgContainer: designTokens.color.bgContainer,
    colorBgElevated: designTokens.color.bgContainer,
    colorBgLayout: designTokens.color.bgPage,
    // 字号阶梯
    fontSize: px(designTokens.fontSize.md),
    fontSizeSM: px(designTokens.fontSize.sm),
    fontSizeLG: px(designTokens.fontSize.lg),
    fontSizeXL: px(designTokens.fontSize.xl),
    // 字体族与行高(D5):只加 designTokens 不改主题,会让 antd 的 Table/Form 仍用系统字体,
    // 与自绘组件形成比「没有令牌」更糟的割裂,故同步注入。
    // 注意 AntD 的 `lineHeight` 是**倍数**不是 px(antd 内部 getLineHeight = (fontSize+8)/fontSize),
    // 直接塞 22 会得到 22 倍行高,故注入 body 这一对(字号/行高)的比值:22/14 ≈ 1.5714。
    fontFamily: designTokens.fontFamily.sans,
    // body 档(Caption 12/18 不在 antd 的 SM/LG 两档内,无对应 seed,不注入)。
    lineHeight: px(designTokens.lineHeight.body) / px(designTokens.fontSize.md),
    // 只注入 body 一档等于没改:22/14 ≈ 1.5714 恰是 antd 的默认 seed 倍数,行高照旧。
    // 实测 antd 5.29.3 默认 seed(`themes/seed.js` + `shared/genFontMapToken.js`,base fontSize=14):
    //   lineHeightSM = 20/12 ≈ 1.6667(配默认 fontSizeSM=12 得 20)
    //   lineHeight   = 22/14 ≈ 1.5714
    //   lineHeightLG = 24/16 = 1.5(配默认 fontSizeLG=16 得 24)
    // 而本文件把 fontSizeSM 改成 13:沿用默认 SM 倍数就得 13 × 1.6667 ≈ 21.67,规范要求 20,
    // 这正是 1.2 的缺陷来源;注入 20/13 ≈ 1.5385 才把 13px 拉回 20px。**SM 档是真正的修复**。
    // `lineHeightLG` 的注入值(24/16 = 1.5)与 AntD 默认值**完全相同,不改变任何结果**
    // (默认 16 × 1.5 本就是 24);保留它只是把规范的 `16/24` 这一档在唯一注入点显式登记,
    // 让「三档都从 designTokens 派生」可被一眼核对 —— 它不是本次修复的证据,别拿它当反证。
    lineHeightSM: px(designTokens.lineHeight.bodySmall) / px(designTokens.fontSize.sm),
    lineHeightLG: px(designTokens.lineHeight.h3) / px(designTokens.fontSize.lg),
    // 标题不做注入:antd 的标题行高走 `lineHeightHeading*`(Typography.Title 消费),
    // 而全仓已核查 apps/pc 与 packages/ui 均无 `Typography` 使用点(2026-11-19 grep 0 命中),
    // 无人消费的令牌只会变成下一个「注入了但没生效」,故不注入;有真实使用点再加 18/26、20/28。
    // 圆角
    borderRadius: px(designTokens.radius.md),
    borderRadiusSM: px(designTokens.radius.sm),
    borderRadiusLG: px(designTokens.radius.lg),
    // 间距(8pt 栅格)
    padding: px(designTokens.space['4']),
    paddingSM: px(designTokens.space['3']),
    paddingLG: px(designTokens.space['6']),
    margin: px(designTokens.space['4']),
    marginLG: px(designTokens.space['6']),
  },
}
