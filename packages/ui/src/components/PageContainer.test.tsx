import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PageContainer } from './PageContainer'
import type { PageBreadcrumbItem } from './PageContainer'

afterEach(cleanup)

/** tasks 1.3 的三条验证口径 + 单主操作合法路径(补足 devAssert 的静默分支) */
describe('PageContainer(页面容器,tasks 1.3)', () => {
  it('两个主色操作被拒或降级:首项保留主位、其余降级进次要操作区,并触发开发期断言', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <PageContainer
        title="价目表维护"
        primaryAction={
          <>
            <button type="button">保存并生效</button>
            <button type="button">预览</button>
          </>
        }
      >
        <p>内容</p>
      </PageContainer>,
    )

    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy.mock.calls[0]?.[0]).toContain('只接受一个主操作')
    const region = screen.getByTestId('page-container')
    expect(region.querySelector('[data-slot="primary"]')?.textContent).toBe('保存并生效')
    expect(region.querySelector('[data-slot="secondary"]')?.textContent).toBe('预览')
    errorSpy.mockRestore()
  })

  it('三级路由面包屑一次呈现:唯一一处面包屑导航,父级可点击、末项为当前位置', () => {
    const breadcrumb: PageBreadcrumbItem[] = [
      { label: '经营工作台', onNavigate: () => {} },
      { label: '用工发薪', onNavigate: () => {} },
      { label: '发薪批次详情' },
    ]
    const { container } = render(
      <PageContainer title="发薪批次详情" breadcrumb={breadcrumb}>
        <p>内容</p>
      </PageContainer>,
    )

    // 整个页面只有本容器渲染的一处面包屑(spec「面包屑随层级一致呈现」)
    expect(screen.getByRole('navigation', { name: '面包屑' })).toBeTruthy()
    expect(container.querySelectorAll('[data-breadcrumb-key]')).toHaveLength(3)
    expect(container.querySelectorAll('nav[aria-label="面包屑"] button')).toHaveLength(2)
    expect(container.querySelector('[aria-current="page"]')?.textContent).toBe('发薪批次详情')
  })

  it('无路由环境可渲染:不依赖路由上下文,导航回调由调用方注入', () => {
    render(
      <PageContainer
        title="店铺档案"
        breadcrumb={[{ label: '找好店', onNavigate: () => {} }, { label: '店铺档案' }]}
      >
        <p>档案内容</p>
      </PageContainer>,
    )

    expect(screen.getByRole('heading', { name: '店铺档案' })).toBeTruthy()
    expect(screen.getByText('档案内容')).toBeTruthy()
  })

  it('单个主操作与次要操作并存:各自就位,不触发开发期断言', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <PageContainer
        title="投诉详情"
        primaryAction={<button type="button">提交投诉</button>}
        secondaryActions={[<button key="export" type="button">导出记录</button>]}
      >
        <p>内容</p>
      </PageContainer>,
    )

    expect(errorSpy).not.toHaveBeenCalled()
    const region = screen.getByTestId('page-container')
    expect(region.querySelector('[data-slot="primary"]')?.textContent).toBe('提交投诉')
    expect(region.querySelector('[data-slot="secondary"]')?.textContent).toBe('导出记录')
    errorSpy.mockRestore()
  })
})
