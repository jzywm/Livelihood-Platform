import { theme } from 'antd'
import type { CSSProperties } from 'react'
import { getCreditTier } from '../../../shared/src/credit'
import { designTokens } from '../tokens/tokens'
import { CREDIT_TIER_TONE, creditToneColor } from './creditTone'

/**
 * 红黑榜(tasks 3.2,spec「红黑榜按分档语义呈现且分档只有一处来源」)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——自绘榜单,不透传任何底层组件属性;颜色取主题令牌,间距/圆角取 designTokens;
 * - 收窄:`items` 只承载「条目键 + 主体名 + 分值 + 可选可信度指标」,**档位 MUST NOT 由调用方传入**,
 *   一律由 `getCreditTier(score)` 派生(`data-tier` 即该结果);分档语义一律「图标 + 文字 + 语义色」
 *   三者并存,不得只靠颜色;`onSelect` 缺省时条目不可点击、不渲染 button(不留无动作按钮);
 *   `emptyText` 缺省「暂无榜单数据」、`testId` 缺省 'rank-list';本组件不取数、不判断角色与权限;
 * - 断言:「条目 data-tier 由分数派生(边界三点)」「分档文字与图标并存且图标对读屏隐藏」
 *   「点击条目回调 key」「空列表呈现 emptyText」(RankList.test.tsx)。
 *
 * 阈值来自 `@minsheng/shared` 的 `CREDIT_TIER_THRESHOLDS`,颜色与图标来自 `./creditTone`,
 * 本组件不持有阈值与色值字面量。
 */

/** 图标容器样式:随字号缩放(width/height 取 1em),不参与文字排版 */
const ICON_STYLE: CSSProperties = { display: 'block', flexShrink: 0 }

/** 榜单条目:档位由 score 派生,不提供档位入参(唯一来源约束) */
export interface RankListItem {
  /** 条目键:回调与 React key 用,不参与展示 */
  key: string
  /** 主体名(脱敏后的展示名) */
  name: string
  /** 信用分:档位由它派生 */
  score: number
  /** 可信度指标等附加文案(可选),如「近一年无处罚」 */
  metric?: string
}

export interface RankListProps {
  /** 榜单条目,按传入顺序呈现(不排序、不筛选) */
  items: readonly RankListItem[]
  /** 榜单标题;缺省时不渲染标题节点,区域可访问名称回退「红黑榜」 */
  title?: string
  /** 条目点击回调(收条目键);缺省时条目不可点击 */
  onSelect?: (key: string) => void
  /** 空列表文案,缺省「暂无榜单数据」 */
  emptyText?: string
  /** 断言定位标识,缺省 'rank-list' */
  testId?: string
}

export function RankList({
  items,
  title,
  onSelect,
  emptyText = '暂无榜单数据',
  testId = 'rank-list',
}: RankListProps) {
  const { token } = theme.useToken()

  return (
    <section aria-label={title ?? '红黑榜'} data-testid={testId}>
      {title ? (
        <h3
          style={{
            margin: 0,
            marginBottom: designTokens.space['3'],
            fontSize: designTokens.fontSize.lg,
            fontWeight: 600,
            color: token.colorText,
          }}
        >
          {title}
        </h3>
      ) : null}

      {items.length === 0 ? (
        <p
          data-testid={`${testId}-empty`}
          style={{ margin: 0, color: token.colorTextSecondary, fontSize: token.fontSizeSM }}
        >
          {emptyText}
        </p>
      ) : (
        <ul
          style={{
            margin: 0,
            padding: 0,
            listStyle: 'none',
            display: 'flex',
            flexDirection: 'column',
            gap: designTokens.space['2'],
          }}
        >
          {items.map((item, index) => {
            // 档位由分数派生(唯一来源);组件不接受外部档位入参
            const tier = getCreditTier(item.score)
            const spec = CREDIT_TIER_TONE[tier]
            // 语义色只经 creditTone.tsx 的映射取令牌,本组件不写色值
            const { fg, bg } = creditToneColor(spec.tone, token)
            const TierIcon = spec.Icon

            // 图标(对读屏隐藏)+ 分档文字 + 分数三者并存:语义不单靠颜色
            const content = (
              <>
                <TierIcon style={ICON_STYLE} />
                <span style={{ flex: 1, minWidth: 0, color: token.colorText }}>{item.name}</span>
                <span>{spec.label}</span>
                <span style={{ fontWeight: 600 }}>{item.score} 分</span>
                {item.metric ? (
                  <span style={{ color: token.colorTextSecondary, fontSize: token.fontSizeSM }}>
                    {item.metric}
                  </span>
                ) : null}
              </>
            )

            const rowStyle: CSSProperties = {
              display: 'flex',
              alignItems: 'center',
              gap: token.paddingXXS,
              width: '100%',
              boxSizing: 'border-box',
              paddingBlock: designTokens.space['2'],
              paddingInline: designTokens.space['3'],
              borderRadius: designTokens.radius.sm,
              background: bg,
              color: fg,
              fontSize: token.fontSize,
            }

            return (
              // data-tier 即 shared 的派生结果,data-rank-index 为榜单位次下标(从 0 起,取传入顺序)
              <li
                key={item.key}
                data-tier={tier}
                data-rank-index={index}
                style={{ display: 'flex' }}
              >
                {onSelect ? (
                  <button
                    type="button"
                    // 可访问名称固定为「主体名 + 分档 + 分数」,读屏同样拿到分档语义(不靠颜色)
                    aria-label={`${item.name} ${spec.label} ${item.score} 分`}
                    onClick={() => onSelect(item.key)}
                    style={{
                      ...rowStyle,
                      border: `1px solid ${token.colorBorder}`,
                      cursor: 'pointer',
                      font: 'inherit',
                      textAlign: 'left',
                    }}
                  >
                    {content}
                  </button>
                ) : (
                  <div style={rowStyle}>{content}</div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}