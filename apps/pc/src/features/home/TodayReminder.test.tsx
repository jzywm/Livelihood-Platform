/**
 * 今日提醒条用例(openspec 变更 add-frontend-home-page · 任务 4.5 验证口径)。
 *
 * 覆盖 spec Requirement「今日提醒条」的两个场景与任务验证要求:
 * - 有 `PROCESSING` → 展示提醒条且可跳 `/complaints`(Scenario「有处理中投诉时提醒」);
 * - 无 `PROCESSING`(空数组)→ 不渲染任何内容,其余模块不受影响(Scenario「无处理中投诉时不渲染」);
 * - 请求失败 / 无权限 → 按选定降级策略断言,且不抛错到上层(spec「获取失败 MUST NOT 阻塞首页其余模块渲染」);
 * - 缺省取数(后端未实现,P-10 / 裁决 #4)→ 走契约形状占位数据,提醒条照常可用。
 *
 * 测试风格照 RecommendedShopsCard.test.tsx:独立 QueryClient(retry: 0)+ MemoryRouter,
 * 用 Route 占位页断言目标路径到达(目标页本体未交付,同口径 P-13)。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@minsheng/api-client'
import { createQueryClient } from '../../query/client'
import { TodayReminder } from './TodayReminder'
import { MY_COMPLAINTS_MOCK, MY_COMPLAINTS_TOTAL_MOCK } from './data/myComplaints'
import type { ProcessingComplaintsPage } from './data/myComplaints'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** `/complaints` 目标页占位文案:断言跳转到达(S-10 页面本体未交付) */
const COMPLAINTS_MARKER = 'S-10 我的投诉列表页(测试占位)'

/** 用例注入独立查询客户端(关闭自动重试),避免用例间共享缓存与重试计数 */
const renderReminder = (load?: () => Promise<ProcessingComplaintsPage>) =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<TodayReminder load={load} />} />
          <Route path="/complaints" element={<p>{COMPLAINTS_MARKER}</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

/** 构造一页取数结果:total 缺省等于本页条数(用例需要「总数 > 本页」时显式传 total) */
const pageOf = (list: typeof MY_COMPLAINTS_MOCK, total = list.length): ProcessingComplaintsPage => ({
  list: [...list],
  total,
})

/** 期望的提醒文案(逐字对齐线框 G-03 口径,数字取给定条数) */
const expectedSummary = (count: number): string => `今日提醒：您有 ${count} 条投诉处理进度更新`

describe('今日提醒条 · TICKET-02(任务 4.5)', () => {
  it('有处理中投诉时渲染提醒条:文案含条数、role=status、整条可点击跳 /complaints', async () => {
    renderReminder(() => Promise.resolve(pageOf(MY_COMPLAINTS_MOCK)))

    const bar = await screen.findByTestId('home-today-reminder')
    // 一条提醒条:MUST 是「可播报的提醒」,文案按线框口径并带真实条数
    expect(bar.getAttribute('role')).toBe('status')
    expect(bar.textContent).toContain(expectedSummary(MY_COMPLAINTS_MOCK.length))
    // 整条即链接:可访问名称含条数,href 指向 S-10 我的投诉
    const link = screen.getByRole('link', {
      name: (name: string) => name.includes(expectedSummary(MY_COMPLAINTS_MOCK.length)),
    })
    expect(link.getAttribute('href')).toBe('/complaints')

    // 点击整条提醒 → 到达我的投诉列表页(跳转逻辑先行,目标页本体占位)
    expect(screen.queryByText(COMPLAINTS_MARKER)).toBeNull()
    fireEvent.click(link)
    expect(await screen.findByText(COMPLAINTS_MARKER)).toBeTruthy()
  })

  it('0 条时不渲染任何内容:没有提醒条、没有空态提示、DOM 为空(spec MUST NOT 渲染)', async () => {
    const { container } = renderReminder(() => Promise.resolve({ list: [], total: 0 }))

    // 加载细条消失后,本模块不输出任何节点(空态 = 提醒条不存在,而不是「空态提示」)
    await waitFor(() => expect(container.innerHTML).toBe(''))
    expect(screen.queryByTestId('home-today-reminder')).toBeNull()
    expect(screen.queryByTestId('home-today-reminder-degraded')).toBeNull()
    expect(screen.queryByTestId('home-today-reminder-skeleton')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('请求失败时只降级为一行提示(含原因与重试),不抛错、不渲染整块错误区', async () => {
    const load = vi
      .fn<() => Promise<ProcessingComplaintsPage>>()
      .mockRejectedValueOnce(new ApiError('投诉服务未就绪', { kind: 'network' }))
      .mockResolvedValueOnce(pageOf(MY_COMPLAINTS_MOCK))
    renderReminder(load)

    const degraded = await screen.findByTestId('home-today-reminder-degraded')
    // 网络类失败按四态 §4.4 区分文案,结论落在「投诉进度暂时取不到」
    expect(degraded.textContent).toContain('投诉进度暂时取不到')
    // 不阻塞其余模块:没有 DataStateBoundary 的整块错误区(role=alert),也没有假成功
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByTestId('home-today-reminder')).toBeNull()
    expect(load).toHaveBeenCalledTimes(1)

    // 重试可重入:恢复为正常提醒条
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.getByTestId('home-today-reminder')).toBeTruthy())
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('无权限(2002)同样不阻塞:给一行无权说明,不按成功渲染、也不给无效重试', async () => {
    renderReminder(() =>
      Promise.reject(new ApiError('无权读取我的投诉', { kind: 'forbidden', code: 2002 })),
    )

    const degraded = await screen.findByTestId('home-today-reminder-degraded')
    expect(degraded.textContent).toContain('无权')
    // 无权限不落错误态整块区,也不渲染提醒条(不按有权限渲染)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByTestId('home-today-reminder')).toBeNull()
    // 重试无法改变角色授权,故无权限态不给重试按钮(避免无效动作)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('后端未交付时缺省取数走契约形状占位数据,提醒条照常可用(P-10 / 裁决 #4)', async () => {
    // 不注入 load:缺省即注入层 fetchProcessingComplaints 的 dev 态占位分支
    renderReminder()

    const bar = await screen.findByTestId('home-today-reminder')
    expect(MY_COMPLAINTS_MOCK.length).toBeGreaterThan(0)
    // 计数取契约 total(而非本页条数):占位数据刻意让 total > list.length,少报缺陷在此暴露
    expect(MY_COMPLAINTS_TOTAL_MOCK).toBeGreaterThan(MY_COMPLAINTS_MOCK.length)
    expect(bar.textContent).toContain(expectedSummary(MY_COMPLAINTS_TOTAL_MOCK))
    expect(bar.textContent).not.toContain(expectedSummary(MY_COMPLAINTS_MOCK.length))
    // 占位数据全部为处理中状态(今日提醒只数 PROCESSING)
    expect(MY_COMPLAINTS_MOCK.every((item) => item.status === 'PROCESSING')).toBe(true)
  })

  it('加载态是一行细条而非大块骨架:单行单列,数据到达后替换为提醒条', async () => {
    renderReminder(() => Promise.resolve(pageOf(MY_COMPLAINTS_MOCK)))

    const skeleton = screen.getByTestId('home-today-reminder-skeleton')
    expect(screen.queryByTestId('home-today-reminder')).toBeNull()
    // 细条口径:1 行 × 1 列、无表头行——不占大块首屏高度
    expect(skeleton.querySelectorAll('tbody tr')).toHaveLength(1)
    expect(skeleton.querySelectorAll('tbody td')).toHaveLength(1)
    expect(skeleton.querySelectorAll('thead tr')).toHaveLength(0)

    await screen.findByTestId('home-today-reminder')
    expect(screen.queryByTestId('home-today-reminder-skeleton')).toBeNull()
  })
})