/**
 * 找好店筛选条(openspec 变更 add-shops-page · 任务 2.1;
 * 品类改枚举下拉见 unblock-pc-crawl-and-fix-category-filter · design D1 / D2)。
 *
 * 职责:把 `FilterBar` 的三项受控值接到页面层,不取数、不自持状态、不做本地过滤——
 * 筛选结果由服务端按同一组参数返回(spec「列表以服务端筛选与分页取数」)。
 *
 * 口径:
 * - `category` 必须是既有枚举:`type: 'select'` + `options: SHOP_CATEGORY_OPTIONS`,
 *   选项值与中文标签一律取 `@minsheng/shared` 的品类码表,本文件不写品类字面量;
 *   首项空串「全部」表示不筛,地址栏的 `category` 随之消失。服务端按 `category = ?` 等值过滤,
 *   自由文本会造出「半截输入 → 假空态」(BUG-02),故品类控件不得退回文本框;
 *   契约目前没有品类枚举接口(P-64 已登记缺口),字典是本期快照,后端新增品类须先同步 shared;
 * - `minScore` 用「全部 + shared 的两条信用档下界」三档预设,阈值一律从
 *   `CREDIT_TIER_THRESHOLDS` 派生(本文件不写具体阈值字面量),传给页面的是数字而不是字符串
 *   (design D2;`ShopsListParams.minScore` 是数字);
 * - 值不在预设三档时(契约允许 0~100 任意数字,地址栏可手改)追加一个临时选项,标签
 *   「N 分及以上」、值为该数字,保持选中态可见;**不做档位吸附**,下发的仍是原数字——
 *   吸附会悄悄把「≥70」放宽成「≥60」,改变服务端语义;
 * - 组件内不写颜色 / 间距字面量,控件外观全部由 `@minsheng/ui` 的 `FilterBar` 与设计令牌提供。
 */
import { FilterBar } from '@minsheng/ui'
import type { FilterItem, FilterOption } from '@minsheng/ui'
import { CREDIT_TIER_THRESHOLDS, SHOP_CATEGORY_OPTIONS } from '@minsheng/shared'
import type { ShopsListParams } from './data/merchants'
import type { ShopsFilterName } from './useShopsQueryParams'

export interface ShopsFilterBarProps {
  /** 三个筛选的当前值(来自地址栏解析结果,受控) */
  value: Pick<ShopsListParams, 'keyword' | 'category' | 'minScore'>
  /** 值变化回调:筛选回传字符串(品类为所选枚举值),`minScore` 回传数字 */
  onChange: (name: ShopsFilterName, value: string | number) => void
  /** 禁用整条筛选(取数中或权限受限时由页面决定) */
  disabled?: boolean
}

/**
 * 信用下限的三个预设选项:`0` 是「全部」,另两档直接取 shared 的档位下界。
 * 值仍是字符串(`select` 的 value 形态),标签用派生值插值,避免阈值改动后文案与判定脱节。
 */
const CREDIT_SCORE_OPTIONS: readonly FilterOption[] = [
  { value: '0', label: '全部' },
  {
    value: String(CREDIT_TIER_THRESHOLDS.goodMin),
    label: `${CREDIT_TIER_THRESHOLDS.goodMin} 分及以上`,
  },
  {
    value: String(CREDIT_TIER_THRESHOLDS.excellentMin),
    label: `${CREDIT_TIER_THRESHOLDS.excellentMin} 分及以上`,
  },
]

/**
 * 信用下限的候选项:预设三档 + 必要时追加一个临时选项。
 *
 * 契约的 `minScore` 是 0~100 的任意数字,地址栏可以被手工写成 `?minScore=70`;
 * 而控件只有 0 / 60 / 85 三档,值不在预设里时 `<select>` 匹配不到任何 `<option>`,
 * 浏览器会把选中项显示成空白——筛选其实生效了,用户却看不出当前下限。
 * 因此当值不属于预设三档时追加一个值为该数字、标签为「N 分及以上」的临时选项,
 * 让选中态可见。这里**不做档位吸附**:下发的仍是地址栏原值(70 仍是 70),
 * 不把服务端语义改成「≥60」;吸附会悄悄放宽用户设置的筛选,属数据失真。
 */
const buildCreditScoreOptions = (minScore: number): readonly FilterOption[] => {
  const isPreset = CREDIT_SCORE_OPTIONS.some((option) => option.value === String(minScore))
  // 非有限值不可能来自地址栏(解析层已回落 0),真出现也不追加脏选项
  if (isPreset || !Number.isFinite(minScore)) return CREDIT_SCORE_OPTIONS
  return [...CREDIT_SCORE_OPTIONS, { value: String(minScore), label: `${minScore} 分及以上` }]
}

/**
 * 三个筛选项的定义。顺序即呈现顺序:关键词 → 品类 → 信用下限。
 * `category` 是枚举下拉,候选值直接取 shared 码表(「全部」+ 七个品类);
 * `minScore` 的三档值是数字的字符串形态,由 `handleChange` 转成数字后再交给页面。
 */
const buildFilterItems = (minScore: number): readonly FilterItem[] => [
  { key: 'keyword', label: '关键词', type: 'text' },
  {
    key: 'category',
    label: '品类',
    type: 'select',
    options: SHOP_CATEGORY_OPTIONS,
  },
  {
    key: 'minScore',
    label: '信用下限',
    type: 'select',
    options: buildCreditScoreOptions(minScore),
  },
]

const FILTER_NAMES: readonly ShopsFilterName[] = ['keyword', 'category', 'minScore']

/** `FilterBar` 回调的 key 是宽 string,这里收窄到本组件声明的三个筛选名 */
const isShopsFilterName = (key: string): key is ShopsFilterName =>
  (FILTER_NAMES as readonly string[]).includes(key)

export function ShopsFilterBar({ value, onChange, disabled = false }: ShopsFilterBarProps) {
  const minScore = value.minScore ?? 0

  const handleChange = (key: string, raw: string): void => {
    // disabled 期间不接受任何输入:fieldset 已让控件在浏览器里不可交互,这里再兜一层,
    // 防止程序化触发的 change(如测试/宿主脚本)绕过禁用态写回地址栏
    if (disabled) return
    if (!isShopsFilterName(key)) return
    // 信用下限回传数字:`minScore` 是 0~100 的数字,不是字符串(tasks 2.1 注意 2)
    if (key === 'minScore') {
      onChange('minScore', Number(raw))
      return
    }
    onChange(key, raw)
  }

  return (
    // fieldset 只承担「禁用整条筛选」的语义,原生禁用会传导到内部 input / select;
    // display: contents 让它不产生额外盒子,避免给筛选条再套一层间距。
    <fieldset disabled={disabled} style={{ display: 'contents' }}>
      <FilterBar
        items={buildFilterItems(minScore)}
        values={{
          keyword: value.keyword ?? '',
          category: value.category ?? '',
          minScore: String(minScore),
        }}
        onChange={handleChange}
      />
    </fieldset>
  )
}