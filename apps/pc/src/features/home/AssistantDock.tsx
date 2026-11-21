/**
 * 「问一问」挂载位(右侧常驻侧边按钮 + 右侧助手抽屉容器)——
 * openspec/changes/add-frontend-home-page tasks 5.1(问一问挂载位收口)。
 *
 * 出处与口径:
 * - 线框 G-10(apps/docs/线框图/01-全局公共区-M1.md:235):桌面端右侧常驻侧边按钮
 *   「问一问」,点击展开右侧抽屉;收起态 = 屏幕右缘竖排「问一问」按钮(移动端底部
 *   悬浮球不属 PC 前端范围,不实现);
 * - G-10 口径「主内容区仍在阅读,右侧抽屉不遮主操作列」:抽屉自屏幕右缘滑出、宽度
 *   有界(见 ASSISTANT_DRAWER_WIDTH 注释),左侧导航与主内容区不被整幅遮盖;
 * - 线框 README §1「常驻助手」:问一问本是全局常驻(所有页面可见)。当前只挂在
 *   HomePage(任务 5.1 页面级收口,M1 首页是首个落地页);全局挂载位将来由布局层
 *   统一收口(layouts/ 装配,属壳/布局变更范围)时,把本组件从 HomePage 上移即可,
 *   组件本体不改。
 *
 * 内容边界(design.md Non-Goals「不实现 G-10 助手抽屉内容」):本组件只挂容器,
 * 助手对话内容组件待 ASSIST 前端变更交付,不预造对话 UI(「同一功能不得出现第二套
 * 组件」口径)。
 *
 * 助手 J-02 跳转(tasks 3.3、design.md D6、spec platform-frontend-assistant-jump):
 * 抽屉内渲染注册表派生的 `assistantTargets(roles)` 快捷入口(不维护第二份静态清单),
 * 点击先用 `confirmAssistantJump(entry)` 二次确认(默认 `window.confirm`),返回 true 才导航。
 * 外部链接与越权目标在 `assistantTargets` 过滤后根本不进列表,故既不会弹确认也不会导航;
 * 白名单不替代路由守卫(手工直达越权路由仍由守卫呈现无权限态)。
 *
 * 参数化白名单页(S-02 `/shops/:id`、S-06 `/trace/:code`)是**路由模板**,不是可落地的地址:
 * 直接 `navigate` 模板字面量会得到带 `:id`/`:code` 的无效 URL,故这类条目渲染为不可点击的
 * 说明项(不调用 confirm、不导航),具体实体由助手回复中的具体路径经 `isAssistantTarget`
 * 校验后再落地(后续变更)。可点击按钮只来自**精确路径**条目。
 */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Drawer, designTokens } from '@minsheng/ui'
import { assistantTargets, confirmAssistantJump } from '../assistant/whitelist'
import { selectPermissionRoles, usePermissionStore } from '../../stores/permissionStore'

/**
 * G-10 抽屉宽度:PC 桌面视口取 360px(`apps/docs/UI设计规范.md:189` 抽屉宽 360~400px
 * 的下端,与 @minsheng/ui Drawer 登记的缺省宽度同源);窄窗口按视口六成收窄——
 * 抽屉最多占视口 60%,主内容区与左侧操作列保持可阅读(「右侧抽屉不遮主操作列」)。
 * 令牌层无宽度档,结构常量在调用侧登记(先例:Drawer.tsx 的 DRAWER_DEFAULT_WIDTH)。
 */
const ASSISTANT_DRAWER_WIDTH = 'min(360px, 60vw)'

/**
 * 常驻按钮层级:需盖过 @minsheng/ui Drawer 底层 antd 抽屉的缺省 z-index(1000),
 * 抽屉展开(遮罩铺满视口)时按钮仍可点、承担「再点收起」——这是「常驻」的落点。
 * 非色值;令牌层无 z-index 档,结构常量在调用侧登记(登记先例同上)。
 */
const DOCK_BUTTON_Z_INDEX = 1001

/** 常驻按钮样式:屏幕右缘竖排(G-10 收起态),主色实底,数值全取设计令牌 */
const dockButtonStyle = {
  position: 'fixed',
  right: 0,
  top: '40%',
  zIndex: DOCK_BUTTON_Z_INDEX,
  padding: `${designTokens.space['5']} ${designTokens.space['2']}`,
  border: 'none',
  // 贴屏幕右缘:仅左侧两角给圆角
  borderRadius: `${designTokens.radius.md} 0 0 ${designTokens.radius.md}`,
  background: designTokens.color.primary,
  color: designTokens.color.textOnPrimary,
  fontSize: designTokens.fontSize.md,
  fontWeight: 600,
  // 竖排文案:线框 G-10「屏幕右缘竖排『问一问』侧边按钮」
  writingMode: 'vertical-rl',
  letterSpacing: designTokens.space['1'],
  cursor: 'pointer',
} as const

/** 占位说明排版:正文一档,颜色/字号取令牌 */
const placeholderStyle = {
  margin: 0,
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.text,
  lineHeight: 1.6,
} as const

/** 占位说明的次要行(预告 ASSIST 交付物范围),次要文字档 */
const placeholderHintStyle = {
  margin: 0,
  marginTop: designTokens.space['2'],
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textSecondary,
  lineHeight: 1.6,
} as const

/** 无可跳转目标时的说明:与次要行同档,不渲染空 nav(空地标对读屏是噪音) */
const emptyTargetsStyle = {
  ...placeholderHintStyle,
  marginTop: designTokens.space['4'],
} as const

/**
 * 可跳转目标区块:竖排按钮列表。
 * `<nav>` 承担地标语义(`aria-label` 命名,读屏可跳转区块),按钮即可聚焦目标。
 */
const jumpNavStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  marginTop: designTokens.space['4'],
} as const

/** 单个目标按钮:描边次要样式(不与常驻主色按钮争视觉权重),数值全取令牌 */
const jumpButtonStyle = {
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.primary,
  fontSize: designTokens.fontSize.md,
  lineHeight: 1.6,
  textAlign: 'left',
  cursor: 'pointer',
} as const

/**
 * 参数化目标区块:路由模板(`/shops/:id`、`/trace/:code`)不能直接落地,
 * 故渲染为**不可点击**的说明项(虚线描边 + 次要文字档,与可跳转按钮区分)。
 * 列表样式去掉默认项目符号;`listStyle` 只是排版,不引入新数值。
 */
const paramListStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  margin: 0,
  marginTop: designTokens.space['4'],
  padding: 0,
  listStyle: 'none',
} as const

const paramItemStyle = {
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px dashed ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
  lineHeight: 1.6,
} as const

/**
 * 问一问挂载位:常驻按钮受控开合右侧抽屉。
 * 开合语义:按钮点击切换(展开 / 再点收起);Drawer 自身的关闭通道(Esc、关闭按钮、
 * 遮罩点击)统一走 onClose 回落 open=false——两路都回到收起态,按钮的 aria-expanded
 * 随 open 同步,供读屏感知挂载位状态。
 */
export function AssistantDock() {
  const [open, setOpen] = useState(false)
  // 角色集合是注册表白名单的过滤输入(spec「目标集合随角色集合实时变化」):
  // 订阅 permissionStore 的集合镜像,角色变化即重新派生,不缓存、不留旧角色目标。
  const roles = usePermissionStore(selectPermissionRoles)
  const navigate = useNavigate()
  // 每次渲染按当前角色重新派生(纯函数,结果只依赖 roles,不另存状态)
  const targets = assistantTargets(roles)
  // 精确路径条目才可点击跳转;含 `:` 的是路由模板(参数化页),渲染为不可点击说明项
  const exactTargets = targets.filter((entry) => entry.path !== null && !entry.path.includes(':'))
  const paramTargets = targets.filter((entry) => entry.path !== null && entry.path.includes(':'))

  return (
    <>
      <button
        type="button"
        aria-label="问一问"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        style={dockButtonStyle}
      >
        问一问
      </button>
      {/* 右侧抽屉(G-10):placement 固定右侧;宽度有界(ASSISTANT_DRAWER_WIDTH),
          展开期间主内容区仍在阅读、不遮左侧主操作列——口径见文件头 */}
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        placement="right"
        width={ASSISTANT_DRAWER_WIDTH}
        title="民生小助手（问一问）"
        testId="assistant-drawer"
      >
        {/* 占位说明:对话内容组件待 ASSIST 前端变更交付(任务 5.1 只挂容器) */}
        <p style={placeholderStyle}>助手对话内容组件待 ASSIST 前端变更交付。</p>
        <p style={placeholderHintStyle}>对话消息、快捷操作卡与语音入口将随助手能力上线。</p>
        {/* 助手 J-02:注册表派生的可跳转目标(无目标时才说「暂无」,不渲染空地标) */}
        {targets.length === 0 ? (
          <p style={emptyTargetsStyle}>当前账号暂无可跳转页面</p>
        ) : (
          <>
            {/* 精确路径目标:可点击,确认后跳转 */}
            {exactTargets.length > 0 && (
              <nav aria-label="助手可跳转页面" style={jumpNavStyle}>
                {exactTargets.map((entry) => (
                  <button
                    key={entry.pageId}
                    type="button"
                    style={jumpButtonStyle}
                    onClick={() => {
                      // 二次确认是导航的唯一闸门:取消(或非白名单/非平台内路径)→ 不导航
                      if (!confirmAssistantJump(entry)) return
                      // `path` 已由白名单保证非空,这里仍显式判空以满足类型收窄
                      const path = entry.path
                      if (path !== null) navigate(path)
                    }}
                  >
                    {entry.name}
                  </button>
                ))}
              </nav>
            )}
            {/* 参数化目标:路由模板不是落地地址,只提示「需在对话中指定对象」,不可点击 */}
            {paramTargets.length > 0 && (
              <ul aria-label="需在对话中指定对象的目标" style={paramListStyle}>
                {paramTargets.map((entry) => (
                  <li key={entry.pageId} data-testid="assistant-param-target" style={paramItemStyle}>
                    {entry.name}（需在对话中指定对象）
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Drawer>
    </>
  )
}
