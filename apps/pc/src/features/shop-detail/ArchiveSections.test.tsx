import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { cred } from '@minsheng/api-client/src/generated'
import { ArchiveSections } from './ArchiveSections'

type MerchantArchive = cred.components['schemas']['MerchantArchive']

/**
 * 档案六分区(tasks 2.2 · spec Requirement「档案六分区一屏聚合」):
 * - 六分区同屏、标题齐全且顺序固定(design.md D2);
 * - 单分区为空时原位「暂无」由 ArchiveCard 呈现,其余分区不位移;
 * - 百分比只走 `Intl.NumberFormat`(`0.01 → 1%`、`0.955 → 95.5%`);
 * - `anomalyTags` 在档案卡上方提示,不占分区;
 * - 证照只有一份,不出现契约没有的「许可证」。
 */

/** 六分区键的固定顺序:与 UI设计规范:195 / design.md D2 一致 */
const SECTION_KEYS = [
  'licenses',
  'penalties',
  'inspections',
  'complaintRate',
  'positiveRate',
  'creditScore',
]

/** 六分区标题的固定顺序 */
const SECTION_TITLES = ['证照', '处罚', '抽检', '投诉率', '好评率', '信用分']

const FULL_ARCHIVE: MerchantArchive = {
  merchantId: 'm_20260825001',
  name: '张*饭馆',
  category: '餐饮',
  license: { licenseNo: '91130100**********', validTo: '2030-12-31' },
  punishments: ['2026-03-01 未按规定公示证照', '2026-06-18 后厨卫生不达标'],
  inspections: ['2026-05-12 抽检合格', '2026-08-20 抽检合格'],
  complaintRate: 0.01,
  reviewRate: 0.955,
  creditScore: 90,
  anomalyTags: ['证照 30 天内到期', '近 90 天有 2 次投诉'],
}

afterEach(cleanup)

/** 分区键序列:用于断言「数量 + 顺序」 */
const sectionKeys = (container: HTMLElement): (string | null)[] =>
  Array.from(container.querySelectorAll('[data-section]')).map((node) =>
    node.getAttribute('data-section'),
  )

/** 分区标题序列 */
const sectionTitles = (container: HTMLElement): (string | null)[] =>
  Array.from(container.querySelectorAll('[data-section] h3')).map((node) => node.textContent)

const section = (container: HTMLElement, key: string): HTMLElement => {
  const node = container.querySelector<HTMLElement>(`[data-section="${key}"]`)
  if (node === null) {
    throw new Error(`分区 ${key} 不存在`)
  }
  return node
}

/** 分区内容槽:排除标题文本,只断言该分区呈现的数据 */
const sectionContent = (container: HTMLElement, key: string): string => {
  const slot = section(container, key).querySelector<HTMLElement>('[data-slot="content"]')
  if (slot === null) {
    throw new Error(`分区 ${key} 的内容槽不存在`)
  }
  return slot.textContent ?? ''
}

describe('档案六分区 · CRED-04(tasks 2.2 / design.md D2)', () => {
  it('六分区同屏且标题齐全:分区键与标题按固定顺序渲染', () => {
    const { container } = render(<ArchiveSections archive={FULL_ARCHIVE} />)

    expect(container.querySelectorAll('[data-section]')).toHaveLength(6)
    expect(sectionKeys(container)).toEqual(SECTION_KEYS)
    expect(sectionTitles(container)).toEqual(SECTION_TITLES)
    // 档案卡主体名参与区域可访问名称,便于一屏定位
    expect(screen.getByTestId('shop-archive-card').getAttribute('aria-label')).toBe('张*饭馆档案')
  })

  it('单分区为空不塌陷:处罚为空数组时原位「暂无」,其余五个分区数量与顺序不变', () => {
    const { container } = render(<ArchiveSections archive={{ ...FULL_ARCHIVE, punishments: [] }} />)

    // 空态由 ArchiveCard 原位呈现,本组件不自写文案
    const penalties = section(container, 'penalties')
    expect(penalties.querySelector('[data-empty]')?.textContent).toBe('暂无')
    expect(penalties.querySelector('h3')?.textContent).toBe('处罚')
    // 结构不塌陷:仍是 6 个分区、顺序不变、只有一处空态
    expect(container.querySelectorAll('[data-section]')).toHaveLength(6)
    expect(sectionKeys(container)).toEqual(SECTION_KEYS)
    expect(sectionTitles(container)).toEqual(SECTION_TITLES)
    expect(container.querySelectorAll('[data-empty]')).toHaveLength(1)
    // 其余分区的数据照旧呈现
    expect(section(container, 'licenses').textContent).toContain('91130100**********')
    expect(section(container, 'inspections').querySelectorAll('li')).toHaveLength(2)
  })

  it('抽检为空同样原位空态:其余分区不位移', () => {
    const { container } = render(<ArchiveSections archive={{ ...FULL_ARCHIVE, inspections: [] }} />)

    expect(section(container, 'inspections').querySelector('[data-empty]')?.textContent).toBe('暂无')
    expect(sectionKeys(container)).toEqual(SECTION_KEYS)
    expect(container.querySelectorAll('[data-empty]')).toHaveLength(1)
    expect(section(container, 'penalties').querySelectorAll('li')).toHaveLength(2)
  })

  it('百分比按 Intl.NumberFormat 呈现:0.01 → 1%、0.955 → 95.5%,且 0 不等于无数据', () => {
    const { container } = render(<ArchiveSections archive={FULL_ARCHIVE} />)

    expect(sectionContent(container, 'complaintRate')).toBe('1%')
    expect(sectionContent(container, 'positiveRate')).toBe('95.5%')

    const zero = render(
      <ArchiveSections archive={{ ...FULL_ARCHIVE, complaintRate: 0 }} />,
    ).container
    // 0 是有效费率,不得当作空态
    expect(sectionContent(zero, 'complaintRate')).toBe('0%')
    expect(section(zero, 'complaintRate').querySelector('[data-empty]')).toBeNull()
  })

  it('缺省的投诉率/好评率才呈现空态:undefined 不伪造百分比', () => {
    const archive: MerchantArchive = { ...FULL_ARCHIVE }
    delete archive.complaintRate
    delete archive.reviewRate
    const { container } = render(<ArchiveSections archive={archive} />)

    expect(section(container, 'complaintRate').querySelector('[data-empty]')?.textContent).toBe('暂无')
    expect(section(container, 'positiveRate').querySelector('[data-empty]')?.textContent).toBe('暂无')
    expect(container.querySelectorAll('[data-empty]')).toHaveLength(2)
  })

  it('anomalyTags 出现在档案卡上方提示区,不作为第七分区', () => {
    const { container } = render(<ArchiveSections archive={FULL_ARCHIVE} />)

    const header = screen.getByTestId('shop-archive-anomaly')
    expect(header.textContent).toContain('证照 30 天内到期')
    expect(header.textContent).toContain('近 90 天有 2 次投诉')
    // 提示区自身不带 data-section,分区总数仍是 6
    expect(header.querySelectorAll('[data-section]')).toHaveLength(0)
    expect(container.querySelectorAll('[data-section]')).toHaveLength(6)
    // 位置在档案卡之前(上方的头部提示)
    const card = screen.getByTestId('shop-archive-card')
    expect(card.contains(header)).toBe(false)
    expect(header.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 提示区的标签不占用任何分区标题
    expect(sectionTitles(container)).not.toContain('证照 30 天内到期')
  })

  it('anomalyTags 缺省或为空时不渲染提示区', () => {
    const empty = render(<ArchiveSections archive={{ ...FULL_ARCHIVE, anomalyTags: [] }} />).container
    expect(screen.queryByTestId('shop-archive-anomaly')).toBeNull()
    // 提示区有无都不影响六分区
    expect(empty.querySelectorAll('[data-section]')).toHaveLength(6)
    expect(sectionKeys(empty)).toEqual(SECTION_KEYS)

    cleanup()

    const missing: MerchantArchive = { ...FULL_ARCHIVE }
    delete missing.anomalyTags
    const absent = render(<ArchiveSections archive={missing} />).container
    expect(screen.queryByTestId('shop-archive-anomaly')).toBeNull()
    expect(absent.querySelectorAll('[data-section]')).toHaveLength(6)
    expect(sectionKeys(absent)).toEqual(SECTION_KEYS)
  })

  it('证照只有一个分区:呈现证照号与有效期,页面上不存在「许可证」', () => {
    const { container } = render(<ArchiveSections archive={FULL_ARCHIVE} />)

    expect(container.querySelectorAll('[data-section="licenses"]')).toHaveLength(1)
    expect(sectionTitles(container).filter((title) => title === '证照')).toHaveLength(1)
    expect(section(container, 'licenses').textContent).toContain('91130100**********')
    expect(section(container, 'licenses').textContent).toContain('2030-12-31')
    // 契约没有许可证(design.md D2 / spec「页面 MUST NOT 编造契约没有的许可证」)
    expect(screen.queryByText('许可证')).toBeNull()
    expect(container.textContent).not.toContain('许可证')
  })

  it('处罚/抽检只做列表:条目数与契约数组一致,不补日期或结论', () => {
    const { container } = render(<ArchiveSections archive={FULL_ARCHIVE} />)

    const penalties = Array.from(section(container, 'penalties').querySelectorAll('li')).map(
      (node) => node.textContent,
    )
    const inspections = Array.from(section(container, 'inspections').querySelectorAll('li')).map(
      (node) => node.textContent,
    )
    // 原样呈现,一条字符串对应一条列表项
    expect(penalties).toEqual(FULL_ARCHIVE.punishments)
    expect(inspections).toEqual(FULL_ARCHIVE.inspections)
  })

  it('证照只有证照号时:不崩、不编造有效期占位', () => {
    const { container } = render(
      <ArchiveSections
        archive={{ ...FULL_ARCHIVE, license: { licenseNo: '91130100**********' } }}
      />,
    )

    const licenses = section(container, 'licenses')
    expect(licenses.querySelector('[data-field="licenseNo"]')?.textContent).toBe(
      '91130100**********',
    )
    // 缺失字段不渲染标签、不补占位值
    expect(licenses.querySelector('[data-field="validTo"]')).toBeNull()
    expect(licenses.textContent).not.toContain('有效期至')
    expect(licenses.querySelector('[data-empty]')).toBeNull()
    expect(sectionKeys(container)).toEqual(SECTION_KEYS)
  })

  it('证照为空对象时:该分区原位空态,其余分区不位移', () => {
    const { container } = render(<ArchiveSections archive={{ ...FULL_ARCHIVE, license: {} }} />)

    const licenses = section(container, 'licenses')
    expect(licenses.querySelector('[data-empty]')?.textContent).toBe('暂无')
    expect(licenses.querySelector('[data-field]')).toBeNull()
    expect(sectionKeys(container)).toEqual(SECTION_KEYS)
    expect(container.querySelectorAll('[data-empty]')).toHaveLength(1)
    expect(section(container, 'inspections').querySelectorAll('li')).toHaveLength(2)
  })

  it('JSON null 空值防御:数组与比率传 null 时按无数据处理,不崩也不格式化成 0%', () => {
    // 契约只标可选;运行时接口可能把缺失值写成 JSON null,这里按真实报文形态构造
    const nullish = {
      ...FULL_ARCHIVE,
      license: null,
      punishments: null,
      inspections: null,
      complaintRate: null,
      reviewRate: null,
    } as unknown as MerchantArchive

    const { container } = render(<ArchiveSections archive={nullish} />)

    expect(container.querySelectorAll('[data-section]')).toHaveLength(6)
    expect(sectionKeys(container)).toEqual(SECTION_KEYS)
    // 证照 / 处罚 / 抽检 / 投诉率 / 好评率 五处空态;信用分仍照常呈现
    expect(container.querySelectorAll('[data-empty]')).toHaveLength(5)
    expect(sectionContent(container, 'complaintRate')).toBe('暂无')
    expect(sectionContent(container, 'positiveRate')).toBe('暂无')
    expect(sectionContent(container, 'complaintRate')).not.toContain('%')
  })

  it('信用分分区由 CreditScore 呈现:分数原样、档位不由本组件传入', () => {
    const { container } = render(<ArchiveSections archive={FULL_ARCHIVE} />)

    const credit = section(container, 'creditScore')
    expect(credit.textContent).toContain('90')
    const score = credit.querySelector('[data-testid="credit-score"]')
    expect(score).toBeTruthy()
    // 档位由 CreditScore 按共享阈值派生,本组件不传档位、也不写死 data-tier
    expect(score?.hasAttribute('data-tier')).toBe(true)
  })
})