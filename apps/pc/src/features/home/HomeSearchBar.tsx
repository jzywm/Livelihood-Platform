/**
 * 首页页内搜索(纯导航)—— openspec/changes/add-frontend-home-page tasks 4.1。
 *
 * 依据:
 * - spec consumer-home「快捷入口首屏直达」场景「页内搜索携带关键词跳转」:提交后跳商户
 *   搜索页并携带关键词;
 * - 线框 G-03(apps/docs/线框图/01-全局公共区-M1.md:75):页内搜索框占位文案「搜商户/商品」;
 * - 商户搜索页 S-01 `/shops`(apps/docs/页面清单与信息架构.md §3.2):关键词以
 *   `?keyword=<encodeURIComponent(值)>` 随跳转传递;空关键词(或仅空白字符)不跳转。
 *
 * 提交通道有二:输入框回车、「搜索」按钮。回车经 keyDown 处理并 preventDefault,
 * 避免与将来外层表单的隐式提交叠加出双跳;输入法组词中的回车(选词确认)不视为提交。
 * 宽度由外层「页内搜索」分区控制,本组件只占满父容器。
 */
import { useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { designTokens } from '@minsheng/ui'

/** 商户搜索页 S-01(页面清单与信息架构.md §3.2):搜索提交的落点 */
const SHOPS_PATH = '/shops'

const barStyle = {
  display: 'flex',
  gap: designTokens.space['2'],
  width: '100%',
} as const

const inputStyle = {
  flex: '1 1 auto',
  minWidth: 0,
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.text,
} as const

/** 提交按钮为主操作:主色实底(CTA),数值全取令牌 */
const submitStyle = {
  padding: `${designTokens.space['2']} ${designTokens.space['5']}`,
  border: 'none',
  borderRadius: designTokens.radius.md,
  background: designTokens.color.primary,
  color: designTokens.color.textOnPrimary,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
} as const

export function HomeSearchBar() {
  const navigate = useNavigate()
  const [keyword, setKeyword] = useState('')

  const submit = () => {
    const trimmed = keyword.trim()
    // 空关键词(含仅空白)不跳转:无关键词的搜索没有目标语义
    if (trimmed === '') return
    navigate(`${SHOPS_PATH}?keyword=${encodeURIComponent(trimmed)}`)
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    // 输入法组词中的回车是选词确认,不是搜索提交
    if (event.nativeEvent.isComposing) return
    // 阻断隐式表单提交,回车路径只走这一处
    event.preventDefault()
    submit()
  }

  return (
    <div role="search" aria-label="页内搜索" style={barStyle}>
      <input
        type="search"
        aria-label="页内搜索框"
        placeholder="搜商户/商品"
        value={keyword}
        onChange={(event) => setKeyword(event.target.value)}
        onKeyDown={handleKeyDown}
        autoComplete="off"
        style={inputStyle}
      />
      <button type="button" onClick={submit} style={submitStyle}>
        搜索
      </button>
    </div>
  )
}
