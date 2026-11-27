/**
 * 助手浮窗的领域类型(openspec/changes/add-assistant-dock · G4 任务 2.1~5.5)。
 *
 * 为什么单独成群:对话状态、错误映射、消息流与浮窗容器都要读同一组类型,
 * 若各自就地声明会在 G5 接动作卡/反馈时出现两份同形不同名的 DTO(design.md D3)。
 * 契约类型一律取 `packages/api-client` 的生成物(`@minsheng/api-client/src/generated` 的
 * `assist` 命名空间),本文件只做「换名字」的别名,不重抄 schema 字段——否则
 * `scripts/check-handwritten-api-types.mjs` 会按「同形复制 DTO」判红(05:60 禁止手写接口类型)。
 */

import type { assist } from '@minsheng/api-client/src/generated'

/** 动作卡类型(契约 `ChatAction.type`,G5 的 ActionCards 直接消费) */
export type AssistActionType = assist.components['schemas']['ChatAction']['type']

/** 助手下发的结构化动作卡(design.md 的「动作卡」口径,字段见契约 `ChatAction`) */
export type AssistAction = assist.components['schemas']['ChatAction']

/** 快捷卡(按角色下发;G5 的 QuickActions 消费,本组只留类型与占位槽) */
export type QuickAction = assist.components['schemas']['QuickAction']

/** 单条对话消息(界面侧,D3:消息不进任何浏览器持久化存储) */
export interface ChatMessage {
  /** 界面内唯一键(不是契约 messageId,反馈必须用 messageId) */
  id: string
  role: 'user' | 'assistant'
  text: string
  /** 契约 `ChatReply.messageId`,反馈提交的唯一依据(spec「回答反馈」) */
  messageId?: string
  citations?: { source: string; title: string }[]
  actions?: AssistAction[]
  feedback?: 'useful' | 'useless'
}

/** 对话状态(design.md D3 的四态) */
export type ChatStatus = 'idle' | 'sending' | 'streaming' | 'error'

/** 错误类别:只表达「用户下一步能做什么」,不携带上游原始 code/堆栈(design.md D7) */
export type UiErrorKind = 'rate-limit' | 'ai-unavailable' | 'unauthenticated' | 'network' | 'generic'

/** 界面可行动的失败态 */
export interface UiError {
  kind: UiErrorKind
  /** 面向用户的文案,不含业务码、堆栈、上游地址 */
  message: string
  /** FAQ 建议键(4003 时可带;具体键由后端/知识库口径给出,G4 不自拟) */
  faqKeys?: string[]
  /** 人工入口标签(4003 固定指向 G-01) */
  humanEntry?: string
}