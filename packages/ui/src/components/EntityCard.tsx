import { theme } from 'antd'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import { designTokens } from '../tokens/tokens'

/**
 * 实体卡片底座(tasks 3.4,spec「实体卡片底座只提供结构槽位」)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——自绘结构件,不透传任何底层组件属性;卡片色取 AntD 主题令牌
 *   (`theme.useToken()`),间距/圆角取 `designTokens`,组件内无任何色值字面量;
 * - 收窄:`title` 必填且收窄为 `ReactNode`(文案由调用方给,本组件 MUST NOT 拼装业务格式);
 *   `tags` 收窄为 `readonly ReactNode[]`,按传入顺序呈现、不排序不筛选,**空数组等同缺省**;
 *   `testId` 固化缺省值 `entity-card`;四个可选槽位(`avatar` / `tags` / `meta` / `actions`)
 *   缺省时**不渲染节点**——不留空壳、不占布局;
 *   MUST NOT 内建业务字段映射(不写死「店铺」「供应商」等主体类别或字段名),
 *   MUST NOT 内建跳转逻辑(跳转由 `actions` 里调用方传入的节点或其回调承担;
 *   整卡点击同样以 `onClick` 回调注入,见下);
 * - 断言:「五个槽位按传入内容呈现,顺序为头像+标题+操作区一行、标签行、副信息」
 *   「可选槽位缺省时不渲染空壳且不占布局」「标签行按传入顺序呈现,空数组等同缺省」
 *   「组件不产生链接/按钮等跳转能力,文案全部来自入参」「testId 缺省为 entity-card」
 *   「提供 onClick 时根节点可点击且键盘可达,未提供时根节点无交互属性」
 *   (EntityCard.test.tsx)。
 *
 * 本组件**只提供结构**:不持有业务语义,故店铺与供应商两类主体可共用同一底座
 * (spec 场景「两类主体共用同一底座」)。卡片外观(白底 / 描边 / 圆角)取令牌,与既有
 * 卡片样式同档,调用方可直接把卡头与实体内容放进槽位而不再自建外壳。
 */
export interface EntityCardProps {
  /** 头像槽(可选):任意节点(图片/首字母块);缺省时不渲染该槽位 */
  avatar?: ReactNode
  /** 标题槽(必填):主体名等;文案由调用方给,本组件不改写 */
  title: ReactNode
  /** 标签行(可选):徽章/标签节点数组,按传入顺序呈现;缺省或空数组时不渲染该行 */
  tags?: readonly ReactNode[]
  /** 副信息槽(可选):口径说明、统计等补充内容;缺省时不渲染该槽位 */
  meta?: ReactNode
  /** 操作区槽(可选):入口链接、按钮或回调节点;跳转能力只由调用方注入 */
  actions?: ReactNode
  /**
   * 整卡点击(可选):点击能力以回调注入,本组件不内建路由跳转——跳去哪由调用方决定。
   * 缺省时不输出任何交互属性,根节点保持纯结构 `<section>`(不可点击、不进 Tab 序)。
   */
  onClick?: () => void
  /** 断言定位标识,缺省 'entity-card' */
  testId?: string
}

/**
 * 实体卡片:头像 / 标题 / 标签行 / 副信息 / 操作区五槽位,可选槽位缺省即不渲染
 * (spec 场景「槽位缺省不留空壳」)。头像、标题与操作区同处首行,标签行与副信息依次在下。
 */
export function EntityCard({
  avatar,
  title,
  tags,
  meta,
  actions,
  onClick,
  testId = 'entity-card',
}: EntityCardProps) {
  const { token } = theme.useToken()

  // 是否升级为可交互根节点:只由调用方是否注入回调决定,组件自身不判断业务条件
  const clickable = onClick !== undefined

  /**
   * 键盘等价交互:可点击区域必须键盘可达(Enter / Space 触发)。
   * Space 需 preventDefault —— 否则浏览器按默认行为滚动页面。
   */
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (onClick === undefined) return
    if (event.key === 'Enter') {
      onClick()
      return
    }
    if (event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault()
      onClick()
    }
  }

  const rootStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: designTokens.space['2'],
    padding: designTokens.space['4'],
    background: token.colorBgContainer,
    border: `1px solid ${token.colorBorder}`,
    borderRadius: designTokens.radius.lg,
    color: token.colorText,
  }
  const headStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: designTokens.space['2'],
  }
  const avatarStyle: CSSProperties = { display: 'flex', flexShrink: 0 }
  const titleStyle: CSSProperties = { flex: 1, minWidth: 0 }
  const actionsStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: designTokens.space['1'],
    flexShrink: 0,
  }
  const tagsStyle: CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: designTokens.space['2'],
  }
  const metaStyle: CSSProperties = { minWidth: 0 }

  // 空数组与 undefined 同为「没有标签」:不留空行,不占布局
  const tagList = tags === undefined || tags.length === 0 ? undefined : tags

  return (
    // 未注入 onClick 时下列属性全为 undefined,React 不输出该属性,根节点保持纯结构 section
    <section
      data-testid={testId}
      style={rootStyle}
      data-clickable={clickable ? 'true' : undefined}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={onClick}
      onKeyDown={clickable ? handleKeyDown : undefined}
    >
      {/* 首行是装配位(data-part),不是槽位:头像 / 标题 / 操作区三个槽位落在其中 */}
      <div data-part="head" style={headStyle}>
        {avatar === undefined ? null : (
          <div data-slot="avatar" style={avatarStyle}>
            {avatar}
          </div>
        )}
        <div data-slot="title" style={titleStyle}>
          {title}
        </div>
        {actions === undefined ? null : (
          <div data-slot="actions" style={actionsStyle}>
            {actions}
          </div>
        )}
      </div>
      {tagList === undefined ? null : (
        <div data-slot="tags" style={tagsStyle}>
          {tagList.map((tag, index) => (
            // 逐个包裹:既给出 React key,标签间距也由标签行容器统一承担
            <span key={index} data-slot-item="tag">
              {tag}
            </span>
          ))}
        </div>
      )}
      {meta === undefined ? null : (
        <div data-slot="meta" style={metaStyle}>
          {meta}
        </div>
      )}
    </section>
  )
}

export default EntityCard