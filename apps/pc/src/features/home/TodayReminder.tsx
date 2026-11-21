/**
 * 今日提醒条(openspec 变更 add-frontend-home-page · 任务 4.5 · TICKET-02)。
 *
 * 依据:
 * - spec Requirement「今日提醒条」:已登录用户进入首页,按本人处理中(`PROCESSING`)的投诉数量
 *   展示提醒条;提醒条 MUST 可跳转至我的投诉列表页;数量为 0 时 MUST NOT 渲染提醒条;
 *   提醒数据获取失败 MUST NOT 阻塞首页其余模块渲染。
 * - 线框 apps/docs/线框图/01-全局公共区-M1.md G-03(:84):「今日提醒：您有 1 条投诉处理进度更新」。
 * - 跳转目标:S-10 我的投诉 `/complaints`(apps/docs/页面清单与信息架构.md §3.2)。该页与路由
 *   注册表尚未交付(与口径 P-13 同类:目标页后置、跳转逻辑先行),故此处以路径字面量落地。
 * - 数据源:TICKET-02 `GET /ticket/tickets/mine`(用户裁决 #4);后端未实现(P-10)、
 *   契约真实路径已实现 + dev 态占位数据,见 ./data/myComplaints.ts 文件头。
 * - 取数通道:./data/myComplaints.ts 注入层(`withDevMock` / `isDevMockMode`);
 *   查询键唯一来源 `apps/pc/src/query/keys.ts`(任务 3.3 起首页不再自建键)。
 *
 * 四态取舍(spec「首页数据区四态表达」+ 四态设计说明 §3/§5/§6,与本模块的特殊 MUST 合并后):
 * - 加载态:一行细条骨架(Skeleton 单行单列、与提醒条同高),MUST NOT 用大块卡片骨架——
 *   提醒条本身只有一行高,大骨架会让首屏先撑出一大块再塌陷;细条既能播报 `aria-busy`,
 *   又保持「加载态与最终内容同构」、内容到达几乎不位移。
 * - 空态(计数 0):返回 `null`,**不渲染任何东西**——这是 spec 的明确 MUST
 *   (「数量为 0 时 MUST NOT 渲染提醒条」)。因此本模块**不使用** DataStateBoundary 的空态分支
 *   (它必然渲染「该区域暂无数据 + 引导动作」),空态对该模块的正确表达就是「不存在」。
 * - 错误 / 无权限态:**降级为一条非阻塞提示**(`data-testid="home-today-reminder-degraded"`),
 *   也不使用 DataStateBoundary 的错误态/无权限态分支(那是整块 `role="alert"` / `Empty` 容器,
 *   会把一条可选提醒渲染成首页上的主要失败信息)。取舍理由:
 *   1. spec 只要求「不阻塞其余模块」,并未要求隐藏;隐藏会让用户对「投诉进度暂时看不到」
 *      一无所知,而降级提示既履行 四态 §4.4「说原因 + 怎么办」,又只占一行、不打断首页;
 *   2. 提醒条是**可选信息**:错误时保留「取不到 + 可重试」,成功时自动恢复为正常提醒条;
 *   3. 无权限(2002)不给重试按钮——重试无法改变角色授权,只保留说明,避免制造无效动作。
 * - 成功态:一条可点击的提醒条,文案按线框口径「今日提醒：您有 N 条投诉处理进度更新」,
 *   `role="status"` 让计数在数据到达后对读屏可播报。
 *
 * 装配口径:本模块**不自带** section 地标——pages/HomePage.tsx 已有 `aria-label="今日提醒"`
 * 分区(现为任务占位文案),接入时直接替换该分区内的占位节点即可,不新增同名地标。
 */
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { Skeleton, designTokens } from '@minsheng/ui'
import type { ApiErrorKind } from '@minsheng/api-client'
import { queryKeys, useApiQuery, withQueryParams } from '../../query'
import { PROCESSING_TICKET_STATUS, fetchProcessingComplaints } from './data/myComplaints'
import type { ProcessingComplaintsPage } from './data/myComplaints'

/** 跳转目标:S-10 我的投诉(`/complaints`);页面本体未交付,跳转逻辑先行(同口径 P-13) */
const MY_COMPLAINTS_PATH = '/complaints'

/**
 * 提醒条外框:进行中语义色(03-组件与交互规范 §3「进行中 = primary:处理中/审核中/运输中」),
 * 颜色一律取 designTokens,不写裸色值(02-设计令牌「禁止硬编码色值」)。
 */
const BAR_STYLE: CSSProperties = {
  display: 'block',
  borderRadius: designTokens.radius.md,
  background: designTokens.color.primaryBg,
}

/**
 * 整条即链接:链接为块级盒(display:flex)并占据整条宽度与内边距,使提醒条的**整行**都是
 * 可点击区域(spec「提醒条 MUST 可跳转至我的投诉列表页」)。
 */
const LINK_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  gap: designTokens.space['2'],
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  color: designTokens.color.primary,
  fontSize: designTokens.fontSize.md,
  textDecoration: 'none',
}

/** 右侧动作暗示(动词 + 对象),纯视觉,不进入可访问名称 */
const MORE_STYLE: CSSProperties = {
  flexShrink: 0,
  fontSize: designTokens.fontSize.sm,
  whiteSpace: 'nowrap',
}

/** 降级提示:中性灰 + 虚线边框,视觉权重明显低于正常提醒条(不抢首页注意力) */
const DEGRADED_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: designTokens.space['2'],
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px dashed ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgPage,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
}

/** 降级提示里的「重试」:文字按钮,与 DataStateBoundary 的重试同为原生 button 用语 */
const RETRY_STYLE: CSSProperties = {
  flexShrink: 0,
  padding: 0,
  border: 'none',
  background: 'none',
  color: designTokens.color.primary,
  fontSize: designTokens.fontSize.sm,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
}

/**
 * 加载态细条高度:取正文字号令牌,让骨架与提醒条的单行文本同高,数据到达时不推动下方模块
 * (四态设计说明 §4.2「内容到达不位移」)。
 *
 * 偏差登记:Skeleton 的单元格内边距取令牌 paddingSM(12px),提醒条内边距取 space['2'](8px),
 * 两者相差约 2px;此处只保证「一行细条、不占大块首屏高度」,不做像素级等高的额外对齐。
 */
const SKELETON_BAR_HEIGHT = designTokens.fontSize.md

/** 提醒条文案:逐字对齐线框 G-03「今日提醒：您有 1 条投诉处理进度更新」,数字随计数替换 */
function reminderText(count: number): string {
  return `今日提醒：您有 ${count} 条投诉处理进度更新`
}

/**
 * 失败原因文案:按 ErrorKind 区分网络 / 超时 / 登录失效(四态设计说明 §4.4 与 §6.3
 * 「错误态分类文案由统一映射产出」),四类都落在「投诉进度暂时取不到」这一可展示结论上。
 */
function failureText(kind: ApiErrorKind): string {
  switch (kind) {
    case 'network':
      return '网络开小差了，投诉进度暂时取不到'
    case 'timeout':
      return '响应超时了，投诉进度暂时取不到'
    case 'unauthenticated':
      return '登录状态已失效，投诉进度暂时取不到'
    default:
      return '投诉进度暂时取不到，请稍后再试'
  }
}

/** 成功态提醒条:整条可点击跳 `/complaints`,aria-label 含条数(spec + 可访问名称含关键信息) */
function ReminderBar({ count }: { count: number }) {
  const summary = reminderText(count)
  return (
    // role="status":计数在数据到达后对读屏可播报;可点的整行是内部的链接
    <div role="status" data-testid="home-today-reminder" style={BAR_STYLE}>
      <Link to={MY_COMPLAINTS_PATH} aria-label={`${summary}，查看进度`} style={LINK_STYLE}>
        <span>{summary}</span>
        <span aria-hidden="true" style={MORE_STYLE}>
          查看进度 ›
        </span>
      </Link>
    </div>
  )
}

/**
 * 降级提示(错误 / 无权限共用):一行说明 + 可选重试;不抛错、不占整块、不阻塞其余模块
 * (spec「提醒数据获取失败 MUST NOT 阻塞首页其余模块渲染」)。
 */
function DegradedReminder({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="status" data-testid="home-today-reminder-degraded" style={DEGRADED_STYLE}>
      <span>{message}</span>
      {onRetry === undefined ? null : (
        <button type="button" onClick={onRetry} style={RETRY_STYLE}>
          重试
        </button>
      )}
    </div>
  )
}

export interface TodayReminderProps {
  /** 取数函数(注入层):缺省走 TICKET-02 注入层;测试注入以分别驱动四态 */
  load?: () => Promise<ProcessingComplaintsPage>
}

/**
 * 今日提醒条:处理中投诉计数 → 一条可跳转的提醒;0 条不渲染;失败只降级不阻塞。
 */
export function TodayReminder({ load = fetchProcessingComplaints }: TodayReminderProps) {
  const { state, retry } = useApiQuery({
    // 查询键唯一来源 `query/keys.ts`;status 作为参数并进键(design.md D8)
    queryKey: withQueryParams(queryKeys.ticket.listTicketsMine, {
      status: PROCESSING_TICKET_STATUS,
    }),
    query: load,
    // 计数 0 = 空态:判据取契约 total(不是本页条数),见 myComplaints.ts「计数口径」
    isEmpty: (page) => page.total === 0,
  })

  // 加载态:一行细条(选型见文件头「四态取舍」),不渲染大块骨架
  if (state.status === 'loading') {
    return (
      <Skeleton
        rows={1}
        columns={1}
        header={false}
        height={SKELETON_BAR_HEIGHT}
        label="正在获取投诉处理进度"
        testId="home-today-reminder-skeleton"
      />
    )
  }

  // 空态(0 条):MUST NOT 渲染任何东西——不是「空态提示」,是「提醒条不存在」
  if (state.status === 'empty') return null

  // 成功态:文案计数取契约 total(非本页条数),避免 >pageSize 时少报
  if (state.status === 'success') return <ReminderBar count={state.data.total} />

  // 无权限(业务码 2002):只说明、不给重试——重试无法改变角色授权(避免无效动作)
  if (state.status === 'forbidden') {
    return <DegradedReminder message="投诉进度暂时无法查看：当前账号无权读取我的投诉" />
  }

  // 其余错误:说明失败类别 + 重试(重试后可恢复为正常提醒条)
  return <DegradedReminder message={failureText(state.error.kind)} onRetry={retry} />
}