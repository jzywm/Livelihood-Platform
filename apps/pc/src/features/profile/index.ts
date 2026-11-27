/**
 * 画像管理页（G-08）特征模块统一出口（openspec 变更 add-profile-management-page ·
 * 任务 1.1 / 1.3）。
 *
 * 页面只从这里取五个分区组件与锚点口径；每个分区自包含（父裁决 R1：后续波次各由不同 agent
 * 独占一个分区文件），因此本文件**不**包含共享取数层 / query 封装，也不得成为第二个写域入口。
 *
 * 分区标题与锚点常量随分区组件一同导出：页面锚点导航与版式用例据此生成，
 * 避免标题在「分区组件」与「页面导航」两处各写一份而漂移。
 */
export {
  OverviewSection,
  OVERVIEW_SECTION_ID,
  OVERVIEW_SECTION_TITLE,
} from './sections/OverviewSection'
export { SourceSection, SOURCE_SECTION_ID, SOURCE_SECTION_TITLE } from './sections/SourceSection'
export { HabitsSection, HABITS_SECTION_ID, HABITS_SECTION_TITLE } from './sections/HabitsSection'
export { AuditSection, AUDIT_SECTION_ID, AUDIT_SECTION_TITLE } from './sections/AuditSection'
export { FeedsSection, FEEDS_SECTION_ID, FEEDS_SECTION_TITLE } from './sections/FeedsSection'