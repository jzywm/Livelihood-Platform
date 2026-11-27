/**
 * 首页快捷入口(纯导航)—— openspec/changes/trim-pc-to-delivered-scope tasks 1.2。
 *
 * 口径(spec consumer-home「快捷入口首屏直达且只指向 PC 已交付页面」):
 * - 关闭态三入口:「找好店」→ `/shops`、「红黑榜」→ `/rankings`、「我的画像」→ `/me/profile`,
 *   三者都是 PC 端已交付页面,且不依赖任何接口数据即可用(纯导航);
 * - 原「查真伪 / 我要投诉 / 热线」三项**代码保留**,整组挂在
 *   `PC_CONSUMER_OFFSCOPE_ENTRIES`(`./offScopeEntries`)之后:该开关为 `false` 时它们不渲染,
 *   改 `true` 即回到改动前的四入口(G-03 线框原顺序:找好店 / 查真伪 / 我要投诉 / 热线),
 *   网格随之由三列恢复四列。不写注释掉的代码(design D2)。
 *
 * 「查真伪」扫码接线缝(开关恢复后仍有效):全局扫码槽位在顶栏 AppHeader(packages/ui),
 * 形态是 `onScan?: () => void` —— 无参回调,由外壳装配层负责导航(扫码后落 `/trace/:code`,
 * 页内不得自行猜目标码)。本组件把「对接全局扫码」收敛成唯一的 `onScanVerify` 回调缝:
 * prop 缺省时入口仍渲染、仍可聚焦(不置 disabled),点击为 no-op,等待接线。
 * 该 prop 在关闭态不参与渲染,但**不删除**——开关恢复即重新生效。
 *
 * 视口:关闭态三入口以等宽三列网格单行排布,不换行不堆叠,配合外壳 PageContainer 落实
 * 「PC 桌面视口三入口无滚动可见」。
 */
import { useNavigate } from 'react-router-dom'
import { designTokens } from '@minsheng/ui'
import { PC_CONSUMER_OFFSCOPE_ENTRIES } from './offScopeEntries'

export interface QuickEntriesProps {
  /**
   * 「查真伪」点击回调 —— 对接全局扫码的接线缝。
   * 形态对齐 AppHeader 的 `onScan?: () => void`:无参回调,扫码动作与落点由壳装配层决定;
   * 缺省时入口仍渲染且可聚焦,点击为 no-op。
   * 开关 `PC_CONSUMER_OFFSCOPE_ENTRIES` 关闭时不渲染该入口,回调不触发;恢复即重新生效。
   */
  onScanVerify?: () => void
}

/** 商户搜索页 S-01(注册表):找好店入口落点 */
const SHOPS_PATH = '/shops'
/** 红黑榜公示页 S-04(注册表):红黑榜入口落点 */
const RANKINGS_PATH = '/rankings'
/** 个人中心·画像管理 G-08(注册表):我的画像入口落点 */
const PROFILE_PATH = '/me/profile'
/** 发起投诉页 S-09:投诉入口落点(开关之后,关闭态不渲染) */
const COMPLAINT_NEW_PATH = '/complaints/new'
/** 群众诉求(热线)提交页 S-12:热线入口落点(开关之后,关闭态不渲染) */
const APPEAL_NEW_PATH = '/appeals/new'

/** 导航型入口:点击后跳固定路由;扫码型入口:点击只走 onScanVerify 回调缝 */
type QuickEntry =
  | {
      readonly kind: 'navigate'
      readonly ariaLabel: string
      readonly title: string
      /**
       * 副标题文案:句式对齐「名词短语 · 依据/动作」,用词只取既有 spec / ADR 概念
       * (裁决 R-9)。三枚交付面入口均有值;仅旧的开关恢复态入口允许缺省。
       */
      readonly description?: string
      readonly path: string
    }
  | {
      readonly kind: 'scan'
      readonly ariaLabel: string
      readonly title: string
      readonly description?: string
    }

/** 已交付面入口:找好店(原 G-03 保留项) */
const SHOPS_ENTRY: QuickEntry = {
  kind: 'navigate',
  ariaLabel: '快捷入口·找好店',
  title: '找好店',
  description: '搜商户 · 按信用筛选',
  path: SHOPS_PATH,
}

/** 关闭态三入口:全部指向 PC 已交付页面(spec「三入口首屏可见可点」) */
const DELIVERED_ENTRIES: readonly QuickEntry[] = [
  SHOPS_ENTRY,
  {
    kind: 'navigate',
    ariaLabel: '快捷入口·红黑榜',
    title: '红黑榜',
    // 裁决 R-9:红黑同框公示 + CRED 信用等级口径,不引入新说法
    description: '红黑同榜 · 按信用分层',
    path: RANKINGS_PATH,
  },
  {
    kind: 'navigate',
    ariaLabel: '快捷入口·我的画像',
    title: '我的画像',
    // 裁决 R-9:「四权」取 ADR D33 与 profile 契约既有术语
    description: '画像四权 · 随时可撤回',
    path: PROFILE_PATH,
  },
]

/**
 * 非 PC 承载入口(原 G-03 的四项里被替换掉的三项):依赖已裁的 TRACE / TICKET 域,
 * 落地页不属于本期 PC 交付面。代码保留在开关之后,开关开启即恢复。
 */
const OFFSCOPE_ENTRIES: readonly QuickEntry[] = [
  {
    kind: 'scan',
    ariaLabel: '快捷入口·查真伪',
    title: '查真伪',
    description: '扫码验溯源',
  },
  {
    kind: 'navigate',
    ariaLabel: '快捷入口·我要投诉',
    title: '我要投诉',
    description: '三步发起投诉',
    path: COMPLAINT_NEW_PATH,
  },
  {
    kind: 'navigate',
    ariaLabel: '快捷入口·热线',
    title: '热线',
    description: '群众诉求提交',
    path: APPEAL_NEW_PATH,
  },
]

/**
 * 入口清单与列数由开关单点决定:
 * - 关闭(false,当前口径):三入口三列 —— 只指向 PC 已交付页面;
 * - 开启(true):恢复改动前的四入口四列(找好店 / 查真伪 / 我要投诉 / 热线),
 *   整组非 PC 承载入口随之回到首屏。
 */
const ENTRIES: readonly QuickEntry[] = PC_CONSUMER_OFFSCOPE_ENTRIES
  ? [SHOPS_ENTRY, ...OFFSCOPE_ENTRIES]
  : DELIVERED_ENTRIES

/** 网格列数:入口数与列数一一对应,关三列、开四列,均不换行不堆叠 */
const GRID_COLUMNS = `repeat(${ENTRIES.length}, minmax(0, 1fr))`

/** 入口卡样式:颜色/间距/圆角/字号全取设计令牌,不出现字面色值 */
const entryStyle = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: designTokens.space['1'],
  padding: `${designTokens.space['4']} ${designTokens.space['5']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  cursor: 'pointer',
  textAlign: 'start',
} as const

const titleStyle = {
  fontSize: designTokens.fontSize.lg,
  fontWeight: 600,
  color: designTokens.color.text,
  lineHeight: 1.4,
} as const

const descriptionStyle = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textSecondary,
  lineHeight: 1.4,
} as const

export function QuickEntries({ onScanVerify }: QuickEntriesProps) {
  const navigate = useNavigate()

  return (
    <nav
      aria-label="快捷入口"
      style={{
        // 等宽单行:入口数与列数一致(关闭态三列),不换行不堆叠
        display: 'grid',
        gridTemplateColumns: GRID_COLUMNS,
        gap: designTokens.space['3'],
      }}
    >
      {ENTRIES.map((entry) => {
        const handleClick = () => {
          if (entry.kind === 'navigate') {
            navigate(entry.path)
            return
          }
          // 扫码型入口:只回调、不导航 —— 目标 `/trace/:code` 由全局扫码处理器取得码后决定
          onScanVerify?.()
        }
        return (
          <button
            key={entry.ariaLabel}
            type="button"
            aria-label={entry.ariaLabel}
            onClick={handleClick}
            style={entryStyle}
          >
            <span style={titleStyle}>{entry.title}</span>
            {entry.description === undefined ? null : (
              <span style={descriptionStyle}>{entry.description}</span>
            )}
          </button>
        )
      })}
    </nav>
  )
}
