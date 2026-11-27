/**
 * 监管端红黑榜「公示查询」的文案与定位常量
 * (openspec/changes/add-supervise-pages tasks 4.1 / 4.2,design.md D3)。
 *
 * 出处:
 * - design D3:红黑榜复用既有只读榜单件,不新写榜单呈现;页面标题与文案改为「公示查询」,
 *   隐藏一切写意图;
 * - tasks 4.1:标题与文案改为「公示查询」,页面不存在任何写操作按钮;
 * - spec Requirement「红黑榜查询为只读」:入口文案 MUST 表明其为公示查询;
 * - 父 agent 裁决 6:标题文案用「红黑榜公示查询」,若与注册表 `name` 冲突以「公示查询」为准
 *   并登记 DEVIATION。
 *
 * 为什么集中在本文件:标题是「只读语义」的唯一表达点(4.1 的验收口径)。若散落在页面、
 * 包装层与测试里,同一句话会有多份副本,文案变更时必然漂移;此处是唯一出口。
 */

/**
 * 页面唯一 h1:同时承担「这是查询页」的语义(spec Scenario「无写接口不造写入口」)。
 * 用词只取 tasks 4.1 / design D3 给定的「公示查询」,不在此自造副标题或说明文案。
 */
export const SUPERVISE_RANKINGS_TITLE = '红黑榜公示查询'

/**
 * 版式根节点标识(`PageLayout` 的 `testId`):断言据此取监管端本页,
 * 与消费者端 `/rankings` 的 `rankings-page` 区分开(同一份榜单件、两种装配)。
 */
export const SUPERVISE_RANKINGS_PAGE_TEST_ID = 'supervise-rankings-page'