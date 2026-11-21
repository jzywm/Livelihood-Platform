/**
 * 红黑榜品类筛选(openspec/changes/add-rankings-page tasks 2.3)。
 *
 * 依据:
 * - spec「榜单按主体类型与红黑分类取数」:`category` 是服务端筛选参数,筛选变化 MUST 从第 1 页
 *   重新取数,当前筛选 MUST 可从地址栏恢复;
 * - design D5:契约 `category` 是自由字符串(无枚举接口),只用 `FilterBar` 的 `text` 型控件,
 *   MUST NOT 造「农资/生鲜」下拉枚举;响应不回显品类,页面不显示品类 chip;
 * - design D7:URL 读写由组件自持 —— `category` 只在本组件读写,页面装配不转发筛选状态;
 *   `type`/`listType`/`page` 分别由 tabs 与列表侧自持,本组件不改写;
 * - tasks 2.3 注意 3/4:品类变更即重置 `page=1`,不做前端本地过滤。
 *
 * 写 URL 的两条口径:
 * - 空或纯空白 = 无筛选:删除 `category` 参数(不写空串),由缺省语义复位;
 * - 非空按用户输入写入(仅去首尾空白),不校验枚举——契约没有可选值清单,校验属服务端。
 *
 * 本组件不取数、不做任何请求断言:取数由列表侧按同一组 URL 参数完成。
 */
import { useSearchParams } from 'react-router-dom'
import { FilterBar } from '@minsheng/ui'
import type { FilterItem } from '@minsheng/ui'

/** 品类筛选项的稳定键;同时也是 CRED-14 的 query 参数名 */
const CATEGORY_KEY = 'category'
/** 页码参数名:品类变更一律重置为第 1 页(与列表侧共用的 URL 键) */
const PAGE_KEY = 'page'
/** 第 1 页取值:URL 参数是字符串 */
const FIRST_PAGE = '1'

/**
 * 筛选项定义:品类是自由字符串,只有文本输入一种形态。
 * 标签文案「品类」取自 tasks 2.3 与 design D5,不自造「农资/生鲜」候选值。
 */
const FILTER_ITEMS: readonly FilterItem[] = [{ key: CATEGORY_KEY, label: '品类', type: 'text' }]

export function RankingsFilter() {
  const [searchParams, setSearchParams] = useSearchParams()
  const category = searchParams.get(CATEGORY_KEY) ?? ''

  /**
   * 把品类输入落到地址栏:保留地址栏上其它筛选参数(tabs 与列表侧自持的 `type`/`listType`),
   * 只改 `category` 与 `page`。空值删除参数而不是写成空串(tasks 2.3「清空后参数消失」)。
   */
  const applyCategory = (value: string) => {
    const next = value.trim()
    // 值未变化时不动地址栏:避免无意义的导航、历史记录与重渲染
    if (next === category) return

    const params = new URLSearchParams(searchParams)
    if (next === '') {
      params.delete(CATEGORY_KEY)
    } else {
      params.set(CATEGORY_KEY, next)
    }
    // 筛选变化 MUST 从第 1 页重新取数(spec + tasks 2.3 注意 3)
    params.set(PAGE_KEY, FIRST_PAGE)
    // 逐字输入用 replace:每敲一个字压一条历史会让「后退」退回到上一个字符
    setSearchParams(params, { replace: true })
  }

  return (
    <FilterBar
      items={FILTER_ITEMS}
      values={{ [CATEGORY_KEY]: category }}
      // FilterBar 回传 (key, value);本组件只有一个筛选项,key 恒为 CATEGORY_KEY
      onChange={(_key, value) => applyCategory(value)}
    />
  )
}