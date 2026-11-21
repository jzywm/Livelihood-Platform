import { theme } from 'antd'
import type { ReactElement } from 'react'
import { devAssert } from './devAssert'

/**
 * Icon(基础图标,spec「图标经统一组件取用」/ design.md D6 / tasks 2.1)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无 —— 本文件是自绘展示件,不透传任何底层组件属性,也不向外转发 svg 原生属性
 *   (`style` / `className` / `onClick` 一律不开,避免图形被页面就地改造);
 * - 收窄:`name` 只接受 8 个基础母题(新增母题 = 在此加一处定义);`size` 只接受 `'20' | '16'`
 *   两档且**必填**(20 = 导航档、16 = 行内档,两档各指一件事,给缺省值会把调用点的意图藏起来);
 *   `tone` 只接受五档语义色且缺省 `default`(键名本身即「默认档」,不引入新数值);
 *   可访问名称与装饰性二选一 —— 给**非空** `aria-label`(此时输出 `role="img"`)或显式
 *   `aria-hidden`,两者都不给则**类型层不可赋值**(不留「忘了写」的第三种可能);
 *   空串 / 纯空白的 `aria-label` 不构成可访问名称,渲染时按装饰性图标处理
 *   (输出 `aria-hidden`、不输出 `role="img"`),并在开发期经 `devAssert` 报出调用点错误;
 * - 断言:以下收窄面逐条落在 ./Icon.test.tsx ——「八个名称全部渲染」「20 / 16 两档尺寸」
 *   「五种 tone 取对应语义色令牌」「无 aria-label 时须 aria-hidden」「缺可访问性声明编译报错」
 *   「空串 / 纯空白 aria-label 不出现无名 role="img"」。
 *
 * 出处与口径:
 * - 图形:/design.md D6「图标自建 8 枚,不引第三方图标包」——8 枚母题(对勾 / 环链 / 扫码 /
 *   盾牌 / 信用分 / 溯源 / 搜索 / 箭头)全部内联在本文件,不新增依赖、不内联进页面。
 * - 网格与描边:/apps/docs/UI设计规范.md §5——24×24 基础网格,20px(导航)/16px(行内)两档缩放,
 *   描边 2px、端头圆角(本文件 svg 上的 `strokeWidth` / `strokeLinecap` / `strokeLinejoin` 即该口径,
 *   图形内不再出现第二组描边数值)。
 * - 语义色:/UI设计规范.md §5「图标随状态变色(成功绿 / 警告黄 / 危险红 / 信息蓝 / 默认灰)」——
 *   颜色一律取 AntD 主题令牌(`theme.useToken()`,由 `UiThemeProvider` 注入 tokens.ts 的映射),
 *   本文件**没有任何色值字面量**;图形填色只写 `currentColor`,颜色由 svg 的 `color` 令牌值决定。
 * - 与 `../icons` 的分工:`../icons` 是 16 格「状态 / 核验」档位具名图形(徽章内随文字缩放、1em),
 *   本文件是 24 格「基础母题」通用图标组件(导航 / 行内两档固定尺寸、可给可访问名称);
 *   两者都不许业务页面自建第三套图形。
 * - 遗留(见 NEEDS):规范 §5 的「圆角面性 duotone 双色」需要第二层的透明度令牌,
 *   目前 tokens.ts 无此类令牌,故本组按单色描边实现(8 枚一致,不自行拟定透明度数值)。
 */

/** 8 个基础母题:新增母题只能在此加一处定义,页面不得自建图形(design.md D6) */
export type IconName = 'check' | 'chain' | 'scan' | 'shield' | 'credit' | 'trace' | 'search' | 'arrow'

/** 尺寸两档:20(导航)/ 16(行内),取自 UI设计规范.md §5 的网格缩放口径 */
export type IconSize = '20' | '16'

/** 语义色五档:成功 / 警告 / 危险 / 信息 / 默认(UI设计规范.md §5「语义色」) */
export type IconTone = 'success' | 'warning' | 'danger' | 'info' | 'default'

/**
 * 可访问性二选一:要么给出**非空**可访问名(`aria-label`,图形以 `role="img"` 参与可访问树),
 * 要么显式声明为装饰性图形(`aria-hidden`),两者都不给则不满足类型 —— 没有「不写」的默认。
 *
 * TS 表达不出「非空串」,故类型层只约束「给了 / 没给」;空串与纯空白由渲染层 trim 后
 * 按装饰性图标处理,并在开发期用 `devAssert` 报出调用点(见下方 `Icon` 实现)。
 */
type IconA11yProps =
  | { readonly 'aria-label': string; readonly 'aria-hidden'?: false }
  | { readonly 'aria-label'?: undefined; readonly 'aria-hidden': true }

export type IconProps = {
  /** 母题名称(8 选一) */
  readonly name: IconName
  /** 尺寸档,必填:20 = 导航档 / 16 = 行内档 */
  readonly size: IconSize
  /** 语义色档,缺省 default(默认灰) */
  readonly tone?: IconTone
} & IconA11yProps

/**
 * 母题 → 内联 path(24×24 网格坐标,描边口径由 svg 统一给出、图形内只写几何)。
 *
 * 每个母题都只用 `<path>` 表达(含圆弧,用 `a` 命令画环与镜片),
 * 故「8 枚图形只有这一处定义」可以按 path 逐条核对;需要实心点的两处(信用分中心轴、溯源节点)
 * 才就地覆盖 `fill` / `stroke`,其余一律继承 svg 的 `fill="none"` + `stroke="currentColor"`。
 */
const GLYPHS: Record<IconName, ReactElement> = {
  /** 对勾:核验通过 / 甄选(规范 §5「母题」第一项) */
  check: <path d="M4.8 12.5 9.8 17.5 19.2 6.5" />,
  /** 环链:全程溯源 / 全链(两环斜向相扣) */
  chain: (
    <>
      <path d="M9 10.4a4.6 4.6 0 0 1 0 9.2a4.6 4.6 0 0 1 0-9.2Z" />
      <path d="M15 4.4a4.6 4.6 0 0 1 0 9.2a4.6 4.6 0 0 1 0-9.2Z" />
    </>
  ),
  /** 扫码:四角取景框 + 扫描线 */
  scan: (
    <>
      <path d="M4.5 9V6.6a2.1 2.1 0 0 1 2.1-2.1H9.2M14.8 4.5h2.6A2.1 2.1 0 0 1 19.5 6.6V9M19.5 15v2.4a2.1 2.1 0 0 1-2.1 2.1h-2.6M9.2 19.5H6.6A2.1 2.1 0 0 1 4.5 17.4V15" />
      <path d="M4.5 12h15" />
    </>
  ),
  /** 盾牌:安全 / 保障 */
  shield: <path d="M12 3.4 19 6v6.1c0 4.1-3 7.1-7 8.5-4-1.4-7-4.4-7-8.5V6l7-2.6Z" />,
  /** 信用分:环形仪表 + 指针(与 CreditScore 的环形呈现同构) */
  credit: (
    <>
      <path d="M12 4a8 8 0 0 1 0 16a8 8 0 0 1 0-16Z" />
      <path d="M12 12 16 8" />
      <path d="M12 10.9a1.1 1.1 0 0 1 0 2.2a1.1 1.1 0 0 1 0-2.2Z" fill="currentColor" stroke="none" />
    </>
  ),
  /** 溯源:环节时间轴(竖轴 + 两处环节节点,对应溯源页的垂直时间轴) */
  trace: (
    <>
      <path d="M6 3.8v16.4M6 8.2h9.4M6 15.8h6.4" />
      <path d="M6 6.4a1.8 1.8 0 0 1 0 3.6a1.8 1.8 0 0 1 0-3.6Z" fill="currentColor" stroke="none" />
      <path d="M6 14a1.8 1.8 0 0 1 0 3.6a1.8 1.8 0 0 1 0-3.6Z" fill="currentColor" stroke="none" />
    </>
  ),
  /** 搜索:放大镜(镜片 + 手柄) */
  search: (
    <>
      <path d="M10.6 4.4a6.2 6.2 0 0 1 0 12.4a6.2 6.2 0 0 1 0-12.4Z" />
      <path d="M15 15 20 20" />
    </>
  ),
  /** 箭头:指向 / 进入 */
  arrow: (
    <>
      <path d="M4.5 12h14" />
      <path d="M13.2 6.5 19.2 12l-6 5.5" />
    </>
  ),
}

/**
 * 语义色档 → 主题令牌。`danger` 取 `colorError`(令牌键名为 error、语义为危险)。
 *
 * `default` 取 `colorTextSecondary`(#4B5563,「次要文字」)而**不**取 `colorTextTertiary`:
 * 后者在 tokens.ts 里是「辅助 / 占位」色(#8B93A1),作为 16px 图形与白底叠时对比度约 2.9:1,
 * 读不出图形轮廓;规范 §5 只写「默认灰」、未细分到具体键,故取仍属灰阶且可辨的那一档
 * (取舍已登记在 NEEDS,若设计另定灰阶口径改这一处映射即可)。
 */
const TONE_TOKEN: Record<IconTone, 'colorSuccess' | 'colorWarning' | 'colorError' | 'colorInfo' | 'colorTextSecondary'> = {
  success: 'colorSuccess',
  warning: 'colorWarning',
  danger: 'colorError',
  info: 'colorInfo',
  default: 'colorTextSecondary',
}

/**
 * 基础图标:24×24 网格、20 / 16 两档尺寸、五档语义色。
 *
 * 尺寸以 svg 的 `width` / `height` 输出(单位为 px,两档固定,不随字号缩放 —— 与 `../icons`
 * 的 1em 档位图形刻意区分);颜色只经 `color` 一条通道下达,图形内 `currentColor` 随之取色,
 * 故换 tone 只改令牌、不改图形。`data-icon` / `data-tone` 供断言锚定(README §3 范式)。
 */
export function Icon(props: IconProps) {
  const { token } = theme.useToken()
  const { name, size, tone = 'default' } = props
  // 可访问名以 trim 后是否为空判定:空串 / 纯空白不构成可访问名,按装饰性图标处理
  const requestedLabel = props['aria-label']
  const accessibleName = requestedLabel?.trim()
  const decorative = accessibleName === undefined || accessibleName === ''
  devAssert(
    requestedLabel === undefined || accessibleName !== '',
    'Icon 的 aria-label 不能是空串或纯空白:已按装饰性图标处理(aria-hidden),请给出非空可访问名称或改传 aria-hidden',
  )

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : requestedLabel}
      aria-hidden={decorative ? true : undefined}
      focusable={decorative ? 'false' : undefined}
      style={{ color: token[TONE_TOKEN[tone]] }}
      data-icon={name}
      data-tone={tone}
    >
      {GLYPHS[name]}
    </svg>
  )
}