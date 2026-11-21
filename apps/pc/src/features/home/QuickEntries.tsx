/**
 * 首页快捷入口(四枚,纯导航)—— openspec/changes/add-frontend-home-page tasks 4.1。
 *
 * 依据:
 * - 平台红线 R-11「核心诉求(投诉/热线/扫码溯源)首屏直达、投诉 ≤3 步」:四入口不依赖任何
 *   接口数据即可用(spec consumer-home「快捷入口首屏直达」),首屏可见可点;
 * - 线框 G-03(apps/docs/线框图/01-全局公共区-M1.md:77):快捷入口四枚 = 找好店 / 查真伪 /
 *   我要投诉 / 热线,顺序照此;
 * - 目标路由出自 apps/docs/页面清单与信息架构.md §3.2:找好店 S-01 `/shops`、发起投诉
 *   S-09 `/complaints/new`、群众诉求(热线)提交 S-12 `/appeals/new`。
 *
 * 「查真伪」扫码接线缝:全局扫码槽位在顶栏 AppHeader(packages/ui,属在途变更
 * add-frontend-shell-components,尚未从 @minsheng/ui 主入口导出,本组件不得 import 它)。
 * AppHeader 的扫码槽位形态是 `onScan?: () => void` —— 无参回调,由外壳装配层负责导航
 * (扫码后落 `/trace/:code`,页内不得自行猜目标码)。本组件对齐该形态,把「对接全局扫码」
 * 收敛成唯一的 `onScanVerify` 回调缝:壳装配(tasks 2.2)时由 HomePage 把顶栏与页内两个
 * 入口接到同一个全局扫码处理器上。prop 缺省时入口仍渲染、仍可聚焦(不置 disabled),
 * 点击为 no-op,等待接线。
 *
 * 视口:四入口以等宽四列网格单行排布,不换行不堆叠,配合外壳 PageContainer 落实
 * 「PC 桌面视口四入口无滚动可见」(该验证点属布局层,由 2.2 后走查承担)。
 */
import { useNavigate } from 'react-router-dom'
import { designTokens } from '@minsheng/ui'

export interface QuickEntriesProps {
  /**
   * 「查真伪」点击回调 —— 对接全局扫码的接线缝。
   * 形态对齐 AppHeader 的 `onScan?: () => void`:无参回调,扫码动作与落点由壳装配层决定;
   * 缺省时入口仍渲染且可聚焦,点击为 no-op。
   */
  onScanVerify?: () => void
}

/** 商户搜索页 S-01(页面清单与信息架构.md §3.2):找好店入口落点 */
const SHOPS_PATH = '/shops'
/** 发起投诉页 S-09:投诉入口落点,三步内发起(R-11) */
const COMPLAINT_NEW_PATH = '/complaints/new'
/** 群众诉求(热线)提交页 S-12:热线入口落点 */
const APPEAL_NEW_PATH = '/appeals/new'

/** 导航型入口:点击后跳固定路由;扫码型入口:点击只走 onScanVerify 回调缝 */
type QuickEntry =
  | {
      readonly kind: 'navigate'
      readonly ariaLabel: string
      readonly title: string
      readonly description: string
      readonly path: string
    }
  | {
      readonly kind: 'scan'
      readonly ariaLabel: string
      readonly title: string
      readonly description: string
    }

/** 四入口静态配置:纯导航数据,无接口依赖(spec「快捷入口与搜索 MUST 为纯导航行为」) */
const ENTRIES: readonly QuickEntry[] = [
  {
    kind: 'navigate',
    ariaLabel: '快捷入口·找好店',
    title: '找好店',
    description: '搜商户 · 按信用筛选',
    path: SHOPS_PATH,
  },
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
        // 等宽四列单行:不换行不堆叠,配合外壳保障首屏无滚动可见
        display: 'grid',
        gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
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
            <span style={descriptionStyle}>{entry.description}</span>
          </button>
        )
      })}
    </nav>
  )
}
