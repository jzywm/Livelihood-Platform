/**
 * 后台分页收窄用例(openspec 变更 add-backoffice-data-table · 任务 3.2)。
 *
 * 锁三件事:
 * 1. 透传面就是六个显式 props——`PaginationProps` 的键集一次性钉死,任何一项把 antd 的
 *    `defaultPageSize` / `onShowSizeChange` / `simple` 之类的全量透传加回来,这里先失败;
 * 2. 服务端分页语义——页数由服务端 `total` 与 `pageSize` 算出,当前页由调用方给出;
 *    点页码只把 `(目标页, 页大小)` 上报给调用方,组件自身不发请求、不切片;
 * 3. 既有呈现口径不回退——缺省「共 N 条」、`showTotal` 可覆盖、缺省显示每页条数切换器
 *    而 `showSizeChanger={false}` 时隐藏(现有 2 个调用点都传 false)。
 *
 * 断言口径与仓库既有用例一致:antd 把页码写在页码项的 `title` 上,激活项带
 * `ant-pagination-item-active`(`RankingsList.test.tsx` 的 `activePageTitle` 同一取法)。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Pagination } from './Pagination'
import type { PaginationProps } from './Pagination'

afterEach(cleanup)

/** 受控分页必须给变更回调,否则 antd 会把组件当只读并告警;本文件的只读用例都用它 */
const noop = (): void => undefined

/**
 * 编译期 + 运行期双重锁定透传面:
 * `Record<keyof PaginationProps, true>` 要求字面量给出**全部**键——接口多出任何一项,
 * 这里就少一个键而类型报错;少一项则下面的键集断言报错。
 */
const NARROWED_KEYS: Record<keyof PaginationProps, true> = {
  current: true,
  pageSize: true,
  total: true,
  onChange: true,
  showSizeChanger: true,
  showTotal: true,
}

/** 当前激活页(antd 给激活项 li 标 title=页码) */
const activePageTitle = (): string | null | undefined =>
  document.querySelector('.ant-pagination-item-active')?.getAttribute('title')

describe('Pagination 透传面收窄(任务 3.2)', () => {
  it('透传面只有服务端分页的六个显式 props', () => {
    expect(Object.keys(NARROWED_KEYS).sort()).toEqual([
      'current',
      'onChange',
      'pageSize',
      'showSizeChanger',
      'showTotal',
      'total',
    ])
  })

  it('页数由服务端 total 与 pageSize 算出,当前页由调用方给出', () => {
    render(<Pagination current={2} pageSize={20} total={45} onChange={noop} />)

    // 45 条 / 每页 20 条 = 3 页:页数只认服务端 total,前端不参与切片
    expect(screen.getByTitle('1')).toBeTruthy()
    expect(screen.getByTitle('3')).toBeTruthy()
    expect(screen.queryByTitle('4')).toBeNull()
    expect(activePageTitle()).toBe('2')
  })

  it('点页码只上报目标页与页大小,由调用方改写地址栏并重新取数', () => {
    const onChange = vi.fn()
    render(<Pagination current={1} pageSize={20} total={65} onChange={onChange} />)

    // 65 条 / 每页 20 条 = 4 页;点第 3 页把 (3, 20) 交给调用方(组件自己不发请求)
    fireEvent.click(screen.getByTitle('3'))

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(3, 20)
  })

  it('缺省展示「共 N 条」,showTotal 可覆盖缺省统计文案', () => {
    const { unmount } = render(<Pagination current={1} pageSize={10} total={45} onChange={noop} />)

    expect(screen.getByText('共 45 条')).toBeTruthy()
    unmount()

    render(
      <Pagination
        current={1}
        pageSize={10}
        total={12}
        onChange={noop}
        showTotal={(total) => `合计 ${total} 项`}
      />,
    )

    expect(screen.getByText('合计 12 项')).toBeTruthy()
    expect(screen.queryByText('共 12 条')).toBeNull()
  })

  it('showSizeChanger=false 时不渲染每页条数切换器,缺省则渲染', () => {
    const { unmount } = render(
      <Pagination current={1} pageSize={12} total={37} onChange={noop} showSizeChanger={false} />,
    )

    // 页大小由契约写死的列表(找好店 12、红黑榜 20)必须能关掉切换器,否则出现第二套分页口径
    expect(screen.queryByRole('combobox')).toBeNull()
    unmount()

    render(<Pagination current={1} pageSize={10} total={45} onChange={noop} />)

    expect(screen.getByRole('combobox')).toBeTruthy()
  })
})
