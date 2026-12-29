import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { AMOUNT_PLACEHOLDER, DATE_PLACEHOLDER, formatDateTime, formatMoney } from '@minsheng/shared'
import type { cred } from '@minsheng/api-client/src/generated'
import { PriceListSection } from './PriceListSection'

/**
 * 一店一档 · 价目表只读区(tasks 2.3 · spec Requirement「价目表与禁入承诺按契约展示」的
 * Scenario「价目表有版本」/「不造假入口」,design.md D3 / D7):
 * - 三条条目逐项呈现名称 / 规格 / 单位 / 价格;
 * - 金额期望值一律由 `formatMoney` 现算,不抄实现常量、不写字面量金额;
 * - `items: []` 与 `items` 缺省都原位显示「暂无公示」;
 * - 无定价 / 修改入口(区域内按钮数与链接数均为 0);
 * - `version` / `updatedAt` 缺失时对应片段不渲染,不出现「未知」「—」等占位假值。
 */

type PriceListResult = cred.components['schemas']['PriceListResult']
type PriceListItem = cred.components['schemas']['PriceListItem']

/** 契约同形条目:三条,覆盖可选 spec / unit 与一位小数、整数金额 */
const ITEMS: readonly PriceListItem[] = [
  { name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' },
  { name: '有机肥', spec: '25kg/袋', unit: '袋', price: '3200' },
  { name: '育秧盘', unit: '个', price: '1234567.5' },
]

/** 契约同形价目表:版本与更新时间齐全 */
const priceListOf = (patch: Partial<PriceListResult> = {}): PriceListResult => ({
  items: [...ITEMS],
  version: 4,
  updatedAt: '2026-01-15T10:30:00Z',
  ...patch,
})

/** 区域内全部数据行 */
const rows = (): HTMLElement[] => screen.getAllByTestId('price-list-row')

/** 取某一行的某个字段单元格 */
const fieldOf = (row: HTMLElement, field: string): HTMLElement => {
  const cell = row.querySelector<HTMLElement>(`[data-field="${field}"]`)
  if (cell === null) throw new Error(`数据行必须渲染 ${field} 列`)
  return cell
}

afterEach(cleanup)

describe('价目表条目(任务 2.3 / spec Scenario「价目表有版本」)', () => {
  it('三条条目的名称 / 规格 / 单位 / 价格全部渲染', () => {
    render(<PriceListSection priceList={priceListOf()} />)

    const renderedRows = rows()
    expect(renderedRows).toHaveLength(ITEMS.length)

    ITEMS.forEach((item, index) => {
      const row = renderedRows[index]
      expect(row).toBeTruthy()
      expect(fieldOf(row, 'name').textContent).toBe(item.name)
      // 可选字段按契约原样呈现:有值原样输出,缺失留空单元格(不补「—」等占位)
      expect(fieldOf(row, 'spec').textContent).toBe(item.spec ?? '')
      expect(fieldOf(row, 'unit').textContent).toBe(item.unit ?? '')
      // 金额与 shared 的格式化结果逐字一致(期望值现算,不抄实现常量)
      expect(fieldOf(row, 'price').textContent).toBe(formatMoney(item.price))
    })
  })

  it('表头列出名称 / 规格 / 单位 / 价格四列,不出现契约外字段', () => {
    render(<PriceListSection priceList={priceListOf()} />)

    const table = screen.getByTestId('price-list-table')
    const columnKeys = Array.from(table.querySelectorAll('thead th')).map((th) =>
      th.getAttribute('data-column'),
    )
    expect(columnKeys).toEqual(['name', 'spec', 'unit', 'price'])
  })
})

describe('价目表金额(design.md D3 / 裁决 R3)', () => {
  it('金额与 formatMoney 结果一致,且整列格式统一(千分位 + 两位小数)', () => {
    render(<PriceListSection priceList={priceListOf()} />)

    const formatted = rows().map((row) => fieldOf(row, 'price').textContent)
    expect(formatted).toEqual(ITEMS.map((item) => formatMoney(item.price)))
    // 格式统一:全部符合「千分位 + 两位小数」,不出现科学计数法或截断
    for (const text of formatted) {
      expect(text).not.toBeNull()
      expect(text).toMatch(/^\d{1,3}(,\d{3})*\.\d{2}$/)
    }
    // 大额不截断:期望值仍由 formatMoney 现算,用例不抄金额字面量;
    // 这里额外锁「格式不变量」——千万级金额仍是「千分位 + 两位小数」,不出现科学计数法或截断
    expect(formatted[2]).toBe(formatMoney(ITEMS[2].price))
    expect(formatMoney(ITEMS[2].price)).toMatch(/^\d{1,3}(,\d{3})*\.\d{2}$/)
  })

  it('0 元与负价按 formatMoney 现状呈现:0 是真实金额,负价保留符号', () => {
    // 边界条目:0(免费)与负价(冲减)。期望值一律由 formatMoney 现算,
    // 负价口径以 packages/shared/src/money.ts 默认 allowNegative 为准,实现不做特判
    const boundaryItems: readonly PriceListItem[] = [
      { name: '免费检测', unit: '次', price: '0' },
      { name: '退货冲减', unit: '单', price: '-5' },
    ]
    render(<PriceListSection priceList={priceListOf({ items: [...boundaryItems] })} />)

    const cells = rows().map((row) => fieldOf(row, 'price').textContent)
    expect(cells).toEqual(boundaryItems.map((item) => formatMoney(item.price)))
    // 0 是真实金额:不得被占位符或空串冒充
    expect(cells[0]).toBe(formatMoney(0))
    expect(cells[0]).not.toBe(AMOUNT_PLACEHOLDER)
    expect(cells[0]).not.toBe('')
    // 负价:符号保留,不取绝对值、不丢负号
    expect(cells[1]).toBe(formatMoney(-5))
    expect(cells[1]?.startsWith('-')).toBe(true)
  })

  it('金额列(表头与单元格)右对齐且等宽数字,其余列不右对齐', () => {
    render(<PriceListSection priceList={priceListOf()} />)

    const table = screen.getByTestId('price-list-table')
    const priceHeader = table.querySelector<HTMLElement>('thead th[data-column="price"]')
    expect(priceHeader?.style.textAlign).toBe('right')

    const row = rows()[0]
    const priceCell = fieldOf(row, 'price')
    expect(priceCell.style.textAlign).toBe('right')
    expect(priceCell.style.fontVariantNumeric).toBe('tabular-nums')

    // 名称列保持左对齐,金额列的对齐口径不外溢
    const nameCell = fieldOf(row, 'name')
    expect(nameCell.style.textAlign).toBe('left')
    expect(nameCell.style.fontVariantNumeric).toBe('')
  })
})

describe('价目表空态(裁决 R4)', () => {
  it('items 为空数组时原位显示「暂无公示」,不渲染空表格', () => {
    render(<PriceListSection priceList={priceListOf({ items: [] })} />)

    const section = screen.getByTestId('shop-detail-price-list')
    expect(section.textContent).toContain('暂无公示')
    expect(screen.getByTestId('price-list-empty').textContent).toBe('暂无公示')
    // 不留一张只有表头的假表格
    expect(screen.queryByTestId('price-list-table')).toBeNull()
    expect(screen.queryAllByTestId('price-list-row')).toHaveLength(0)
  })

  it('items 缺省时同样显示「暂无公示」', () => {
    const withoutItems = { version: 4, updatedAt: '2026-01-15T10:30:00Z' } as PriceListResult
    render(<PriceListSection priceList={withoutItems} />)

    expect(screen.getByTestId('price-list-empty').textContent).toBe('暂无公示')
    expect(screen.queryByTestId('price-list-table')).toBeNull()
  })

  it('priceList 整个缺省时区块仍原位渲染并显示空态', () => {
    render(<PriceListSection />)

    const section = screen.getByTestId('shop-detail-price-list')
    expect(section).toBeTruthy()
    expect(section.textContent).toContain('暂无公示')
  })
})

describe('价目表只读(design.md D7 / spec Scenario「不造假入口」)', () => {
  it('区域不出现定价 / 修改 / 编辑 / 保存入口,按钮与链接数均为 0', () => {
    render(<PriceListSection priceList={priceListOf()} />)

    const section = screen.getByTestId('shop-detail-price-list')
    // 不提供任何可交互入口,也不用禁用按钮冒充可用功能
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(section.querySelector('button')).toBeNull()
    expect(section.querySelector('a')).toBeNull()
    // 文案层同样不出现定价 / 修改 / 编辑 / 保存字样
    expect(section.textContent ?? '').not.toMatch(/定价|修改|编辑|保存/)
  })
})

describe('价目表版本与更新时间(裁决 R4)', () => {
  it('version 与 updatedAt 齐全时都呈现,更新时间经 shared 格式化', () => {
    const priceList = priceListOf()
    render(<PriceListSection priceList={priceList} />)

    expect(screen.getByTestId('price-list-version').textContent).toBe(`版本：${priceList.version}`)
    expect(screen.getByTestId('price-list-updated-at').textContent).toBe(
      `更新时间：${formatDateTime(priceList.updatedAt)}`,
    )
  })

  it('version 与 updatedAt 缺失时两个片段都不渲染,不写「未知」「—」等占位', () => {
    const withoutMeta = { items: [...ITEMS] } as unknown as PriceListResult
    render(<PriceListSection priceList={withoutMeta} />)

    expect(screen.queryByTestId('price-list-version')).toBeNull()
    expect(screen.queryByTestId('price-list-updated-at')).toBeNull()

    const text = screen.getByTestId('shop-detail-price-list').textContent ?? ''
    expect(text).not.toMatch(/版本|更新时间|未知/)
    expect(text).not.toContain(DATE_PLACEHOLDER)
  })

  it('updatedAt 为空白串或非法时间时同样不渲染该片段(不拿占位符充数)', () => {
    const { rerender } = render(
      <PriceListSection priceList={priceListOf({ updatedAt: '   ' })} />,
    )
    expect(screen.queryByTestId('price-list-updated-at')).toBeNull()

    rerender(<PriceListSection priceList={priceListOf({ updatedAt: 'not-a-date' })} />)
    expect(screen.queryByTestId('price-list-updated-at')).toBeNull()
    // 版本仍在:两个片段各自独立判断,不互相牵连
    expect(screen.getByTestId('price-list-version').textContent).toBe('版本：4')
  })
})
