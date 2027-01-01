/**
 * M-22 商品上架管理页(openspec 变更 add-manage-backoffice-pages · 任务 5.1;
 * spec Requirement「商品与规格库存管理」、design.md D1 / D2 / D6 / D8)。
 *
 * 页面职责(装配层,不写列数组、不直连请求):
 * 1. 列表与状态筛选:经 `useProductsQuery` 取 PROD-2「我的商品」,四态交给
 *    `DataStateBoundary`(与 S-01 同款),筛选用 `FilterBar`,列由 `createProductColumns` 产出;
 * 2. 规格与库存:列表契约没有 `spec` 也没有库存字段,点「详情」时由 `ProductSpecDrawer`
 *    按需请求 `getItems(itemId)`(商品级规格)与 `getItemsSkus(itemId)`
 *    (`SkuView{spec,price,stock,available}`,不分页全量)并缓存 —— 列表渲染不逐行预取(design.md D8);
 * 3. 库存呈现:列表不设库存列(库存是规格级数据,逐行取 SKU 会变成 N+1),
 *    库存统一在详情抽屉按 SKU 展示;售罄以服务端 `available === false` 为准呈现「售罄」,
 *    不空白、不伪造数值(spec Scenario「库存为 0 可辨识」);
 * 4. 批量下架(写操作,两次确认):选中 ≥1 行后 `DataTable` 的批量条出现;点击「批量下架」
 *    先弹 `DangerConfirm`,影响说明含「下架数量 / 下架后不可售 / 影响公示页」;
 *    **确认前不调用任何写函数**,确认后经 `useIntentKey` 取一把非空键、调用一次
 *    `delistProducts`(批次键由意图层给出、逐件派生在数据层完成,D6);取消确认则不发请求、选中态保留。
 *
 * 路由不归本页(任务 7.1 登记 pageId M-22);本文件只导出组件,
 * 路径常量取 `routes/paths.ts` 已有的 `MANAGE_PRODUCTS_PATH`。
 */
import { useEffect, useState } from 'react'
import {
  DataTable,
  DangerConfirm,
  Drawer,
  FilterBar,
  PageLayout,
  Pagination,
  SectionTitle,
  designTokens,
} from '@minsheng/ui'
import { ApiError, prod as prodApi } from '@minsheng/api-client'
import { DataStateBoundary } from '../components/DataStateBoundary'
import { useIntentKey } from '../hooks/useIntentKey'
import { MANAGE_PRODUCTS_PATH } from '../routes/paths'
import { createProductColumns } from '../features/manage/products/columns'
import {
  PRODUCT_DELIST_INTENT,
  PRODUCT_PAGE_SIZE,
  delistProducts,
  useProductsQuery,
} from '../features/manage/products/data'
import type { ProductListItem } from '../features/manage/products/data'
import { ProductSpecDrawer } from '../features/manage/products/ProductSpecDrawer'
import {
  PRODUCT_STATUS_FILTER_ALL,
  PRODUCT_STATUS_FILTER_OPTIONS,
  isProductStatus,
} from '../features/manage/products/display'

/** 页面标题:全页唯一 h1(名称取注册表 M-22「商品上架管理」) */
const PAGE_TITLE = '商品上架管理'

/** 列表区域的区域名与结构标识:四态切换时容器不换(S-01 同款) */
const LIST_LABEL = '商品列表'
const LIST_TEST_ID = 'manage-products-list'

/** 错误态标题槽位:kind → 文案映射仍由四态容器负责 */
const ERROR_TITLE = '商品列表加载失败'

/** 空态文案:说清为什么空,并给可执行的自查方向 */
const EMPTY_TITLE = '还没有商品'
const EMPTY_DESCRIPTION = '完成商品上架后，可在此按状态筛选、查看规格与批量下架'

const CREATE_INTENT = 'prod.create'
const BATCH_ID_PATTERN = /^b_(\d{8})(\d{1,10})$/
const PRICE_PATTERN = /^\d+(\.\d{1,2})?$/
const SUPPLIER_ID_PATTERN = /^s_\w+$/
const fieldStyle = {
  display: 'block',
  width: '100%',
  marginBottom: designTokens.space['3'],
  padding: designTokens.space['2'],
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
} as const

interface CreateForm {
  category: '农资' | '食材'
  batchId: string
  name: string
  spec: string
  price: string
  unit: string
  imageKeys: string
  reportKeys: string
}

const EMPTY_FORM: CreateForm = {
  category: '农资',
  batchId: '',
  name: '',
  spec: '',
  price: '',
  unit: '',
  imageKeys: '',
  reportKeys: '',
}

const listKeys = (value: string): string[] =>
  value.split(/[,，\n]/).map((item) => item.trim()).filter((item) => item !== '')

/** 分页区域的区域名 */
const PAGINATION_LABEL = '商品列表分页'

/** 批量下架的确认文案与影响说明(spec:二次确认必须承载影响说明) */
const DELIST_CONFIRM_TEXT = '确认下架'
const DELIST_TITLE = '批量下架商品'

/** 空选中集合:避免每次渲染换一个新数组引用(意图指纹只认内容,但保持稳定更省事) */
const EMPTY_ITEM_IDS: readonly string[] = []

/** 写操作结果提示:成功用 status,失败 / 未知用 alert */
interface DelistFeedback {
  readonly tone: 'success' | 'error'
  readonly text: string
}

const FEEDBACK_STYLE = {
  margin: 0,
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  fontSize: designTokens.fontSize.sm,
} as const

const HINT_STYLE = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.textSecondary,
} as const

const TOOLBAR_STYLE = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['3'],
} as const

export function ManageProductsPage() {
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  /** 详情抽屉当前查看的商品;`null` 表示关闭 */
  const [detailItem, setDetailItem] = useState<ProductListItem | null>(null)
  /** 待确认下架的选中键;`null` 表示确认框关闭 */
  const [pendingItemIds, setPendingItemIds] = useState<readonly string[] | null>(null)
  const [feedback, setFeedback] = useState<DelistFeedback | null>(null)
  /**
   * 列表实例版本:下架成功后 +1 让 `DataTable` 重挂,清掉它内部的选中态
   * (DataTable 的选择是视图内状态,页面上没有受控入口);
   * 筛选 / 翻页同样通过 key 重挂,避免旧页选中键留在批量条上。
   */
  const [listVersion, setListVersion] = useState(0)
  const [createOpen, setCreateOpen] = useState(false)
  const [createForm, setCreateForm] = useState<CreateForm>(EMPTY_FORM)
  const [supplierId, setSupplierId] = useState('')
  const [supplierLoaded, setSupplierLoaded] = useState(false)
  const [createMessage, setCreateMessage] = useState('')

  const queryStatus = isProductStatus(statusFilter) ? statusFilter : undefined
  const list = useProductsQuery({ status: queryStatus, page, pageSize: PRODUCT_PAGE_SIZE })

  // 一次批量下架 = 一个业务意图:载荷取本次待下架的商品号集合,
  // 键由意图层生成并轮换,页面不自行拼键(D6)
  const intent = useIntentKey({
    intent: PRODUCT_DELIST_INTENT,
    payload: { itemIds: pendingItemIds ?? EMPTY_ITEM_IDS },
    route: MANAGE_PRODUCTS_PATH,
  })

  const createIntent = useIntentKey({
    intent: CREATE_INTENT,
    payload: { ...createForm, supplierId },
    route: MANAGE_PRODUCTS_PATH,
  })

  useEffect(() => {
    let active = true
    setSupplierLoaded(false)
    void prodApi
      .listSuppliersMine()
      .then((result) => {
        if (!active) return
        setSupplierId(result.supplierId ?? '')
        setCreateMessage('')
      })
      .catch(() => {
        if (!active) return
        setSupplierId('')
      })
      .finally(() => {
        if (active) setSupplierLoaded(true)
      })
    return () => {
      active = false
    }
  }, [])

  const openCreate = () => {
    setCreateForm(EMPTY_FORM)
    setCreateMessage('')
    setCreateOpen(true)
  }

  const submitCreate = async (): Promise<void> => {
    setCreateMessage('')
    if (!supplierId || !SUPPLIER_ID_PATTERN.test(supplierId)) {
      setCreateMessage('当前账号未绑定供应商')
      return
    }
    if (!createForm.name.trim() || createForm.name.length > 100) {
      setCreateMessage('商品名称必填且不超过 100 字')
      return
    }
    if (!BATCH_ID_PATTERN.test(createForm.batchId.trim())) {
      setCreateMessage('批次号格式不正确')
      return
    }
    if (!PRICE_PATTERN.test(createForm.price.trim())) {
      setCreateMessage('价格格式不正确（最多两位小数）')
      return
    }
    if (createForm.spec.length > 100 || createForm.unit.length > 20) {
      setCreateMessage('规格不超过 100 字，单位不超过 20 字')
      return
    }
    let failure = ''
    const outcome = await createIntent.submit(async ({ key }) => {
      try {
        await prodApi.createItems(
          {
            supplierId,
            category: createForm.category,
            batchId: createForm.batchId.trim(),
            name: createForm.name.trim(),
            ...(createForm.spec.trim() ? { spec: createForm.spec.trim() } : {}),
            price: createForm.price.trim(),
            ...(createForm.unit.trim() ? { unit: createForm.unit.trim() } : {}),
            ...(listKeys(createForm.imageKeys).length ? { imageKeys: listKeys(createForm.imageKeys) } : {}),
            ...(listKeys(createForm.reportKeys).length ? { reportKeys: listKeys(createForm.reportKeys) } : {}),
          },
          key,
        )
        return { status: 200, code: 0 }
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.code === 1002) failure = '请检查批号、价格等字段格式'
          else if (error.code === 3003) failure = '检测报告已过期，请更换'
          else if (error.code === 2002) failure = '当前账号未绑定供应商'
          else if (error.code === 3005) failure = '供应商资质未就绪'
          else failure = '提交失败，请稍后重试'
        } else {
          failure = '提交失败，请稍后重试'
        }
        throw error
      }
    })
    if (outcome === 'success') {
      setCreateOpen(false)
      setCreateForm(EMPTY_FORM)
      setStatusFilter('REVIEWING')
      setPage(1)
      setListVersion((current) => current + 1)
      list.retry()
    } else if (outcome === 'unknown') {
      setCreateMessage('提交结果未知，请先核对商品列表，不要重复提交')
    } else {
      setCreateMessage(failure || '提交失败，请稍后重试')
    }
  }

  const successPage = list.state.status === 'success' ? list.state.data : undefined
  const total = list.data?.total ?? 0
  const showPagination = successPage !== undefined && total > PRODUCT_PAGE_SIZE
  /**
   * 供应商绑定状态在进页时即确定（不依赖抽屉打开）：
   * - 未绑定（403+2002、返回空 supplierId 或读取失败）时上架入口禁用；
   * - 提示放在列表区域之外，即使 items/mine 的 403 让列表落到通用 forbidden 态，
   *   用户仍能看到「当前账号未绑定供应商」并知道为什么不能上架。
   */
  const supplierUnbound = supplierLoaded && !supplierId

  const handleFilterChange = (_key: string, value: string) => {
    setStatusFilter(isProductStatus(value) ? value : PRODUCT_STATUS_FILTER_ALL)
    // 筛选变化页码归 1:与查询层的筛选指纹归 1 保持同一口径
    setPage(1)
  }

  const handleResetFilter = () => {
    setStatusFilter(PRODUCT_STATUS_FILTER_ALL)
    setPage(1)
  }

  /** 点击批量条:只打开确认框,绝不在这里调写函数(spec「批量下架二次确认」) */
  const handleBatchDelist = (keys: readonly string[]) => {
    if (keys.length === 0) return
    setFeedback(null)
    setPendingItemIds([...keys])
  }

  /** 取消确认:关框、不发请求;`DataTable` 未被重挂,选中态原样保留 */
  const handleCancelDelist = () => {
    setPendingItemIds(null)
  }

  /**
   * 确认下架:确认后才进入写路径。键由意图层给出且必然非空,
   * 一次批量下架只调用一次 `delistProducts`;批次键由意图层给出,逐件派生 `<批次键>:<itemId>`
   * 由数据层完成(每件幂等域独立,见 `delistItemIntentKey`)。
   */
  const handleConfirmDelist = async (): Promise<void> => {
    const itemIds = pendingItemIds ?? []
    if (itemIds.length === 0) return

    setFeedback(null)
    const outcome = await intent.submit(async ({ key }) => {
      await delistProducts(itemIds, key)
      // 显式回成功分类:意图层据此轮换键,业务数据无需回传
      return { status: 200, code: 0 }
    })

    setPendingItemIds(null)
    if (outcome === null) return

    if (outcome === 'success') {
      setFeedback({ tone: 'success', text: `已下架 ${itemIds.length} 件商品。` })
      setListVersion((current) => current + 1)
      // 下架改变商品状态:重取当前页,避免列表继续显示「已上架」
      list.retry()
      return
    }

    if (outcome === 'unknown') {
      // 未知结果不得按失败处理(不显示「下架失败」),提示用户先核对再决定是否重试
      setFeedback({
        tone: 'error',
        text: '下架结果未知，请先核对商品状态；确认前请不要重复提交。',
      })
      return
    }

    setFeedback({ tone: 'error', text: '下架失败，请稍后重试。' })
  }

  return (
    <PageLayout title={PAGE_TITLE} testId="manage-products-page">
      <SectionTitle>商品列表</SectionTitle>
      <p style={HINT_STYLE}>
        规格：列表接口不返回，点击「详情」按需读取；库存：点击「详情」按 SKU 查看。
      </p>

      <div style={TOOLBAR_STYLE}>
        <button
          type="button"
          onClick={openCreate}
          disabled={supplierUnbound}
          data-testid="open-create-product"
        >
          上架商品
        </button>
        <FilterBar
          items={[
            {
              key: 'status',
              label: '商品状态',
              type: 'select',
              options: PRODUCT_STATUS_FILTER_OPTIONS,
            },
          ]}
          values={{ status: statusFilter }}
          onChange={handleFilterChange}
          onReset={handleResetFilter}
          label="筛选"
          testId="manage-products-filter"
        />
      </div>
      {supplierUnbound ? (
        <p role="alert" data-testid="supplier-unbound-notice">
          当前账号未绑定供应商
        </p>
      ) : null}

      {feedback === null ? null : (
        <p
          role={feedback.tone === 'success' ? 'status' : 'alert'}
          data-testid="manage-products-feedback"
          style={{
            ...FEEDBACK_STYLE,
            color:
              feedback.tone === 'success'
                ? designTokens.color.success
                : designTokens.color.error,
          }}
        >
          {feedback.text}
        </p>
      )}

      <DataStateBoundary
        state={list.state}
        label={LIST_LABEL}
        testId={LIST_TEST_ID}
        shape={{ rows: PRODUCT_PAGE_SIZE }}
        onRetry={list.retry}
        errorTitle={ERROR_TITLE}
        emptyTitle={EMPTY_TITLE}
        emptyDescription={EMPTY_DESCRIPTION}
        emptyAction={<button type="button" onClick={openCreate}>上架商品</button>}
      >
        {(pageData) => (
          <DataTable
            // 筛选 / 翻页 / 下架成功后重挂:清掉视图内选中态,避免旧页选中键留在批量条上
            key={`${statusFilter}-${page}-${listVersion}`}
            columns={createProductColumns(setDetailItem)}
            dataSource={pageData.list ?? []}
            rowKey={(item) => item.itemId}
            testId="manage-products-table"
            batchActions={[
              {
                key: 'delist',
                label: '批量下架',
                danger: true,
                onClick: handleBatchDelist,
              },
            ]}
            pager={
              showPagination ? (
                <nav aria-label={PAGINATION_LABEL} data-testid="manage-products-pagination">
                  <Pagination
                    current={page}
                    pageSize={PRODUCT_PAGE_SIZE}
                    total={total}
                    showSizeChanger={false}
                    onChange={(next) => setPage(next)}
                  />
                </nav>
              ) : undefined
            }
          />
        )}
      </DataStateBoundary>

      {/* 规格按需读取:只有选中某件商品时抽屉才打开并发起一次详情请求 */}
      <ProductSpecDrawer item={detailItem} onClose={() => setDetailItem(null)} />

      <Drawer open={createOpen} onClose={() => setCreateOpen(false)} title="上架商品" width={520} testId="create-product-drawer">
        <form onSubmit={(event) => { event.preventDefault(); void submitCreate() }} data-testid="create-product-form">
          <label htmlFor="create-supplier-id">供应商编号</label>
          <input
            id="create-supplier-id"
            aria-label="供应商编号"
            readOnly
            value={supplierId}
            placeholder="读取当前账号绑定"
            style={
              supplierId
                ? {
                    ...fieldStyle,
                    backgroundColor: designTokens.color.bgContainer,
                    color: designTokens.color.textSecondary,
                  }
                : fieldStyle
            }
          />
          {!supplierLoaded ? <p>正在读取供应商绑定…</p> : null}
          {supplierLoaded && !supplierId ? <p role="alert">当前账号未绑定供应商，暂不可提交</p> : null}
          <label htmlFor="create-category">品类</label>
          <select id="create-category" value={createForm.category} onChange={(e) => setCreateForm({ ...createForm, category: e.target.value as '农资' | '食材' })} style={fieldStyle}>
            <option value="农资">农资</option><option value="食材">食材</option>
          </select>
          <label htmlFor="create-batch-id">批次号</label>
          <input id="create-batch-id" aria-label="批次号" value={createForm.batchId} placeholder="b_YYYYMMDD001" onChange={(e) => setCreateForm({ ...createForm, batchId: e.target.value })} style={fieldStyle} />
          <label htmlFor="create-name">商品名称</label>
          <input id="create-name" aria-label="商品名称" maxLength={100} value={createForm.name} onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })} style={fieldStyle} />
          <label htmlFor="create-spec">规格</label>
          <input id="create-spec" aria-label="规格" maxLength={100} value={createForm.spec} onChange={(e) => setCreateForm({ ...createForm, spec: e.target.value })} style={fieldStyle} />
          <label htmlFor="create-price">价格（元）</label>
          <input id="create-price" aria-label="价格（元）" value={createForm.price} placeholder="128.00" onChange={(e) => setCreateForm({ ...createForm, price: e.target.value })} style={fieldStyle} />
          <label htmlFor="create-unit">单位</label>
          <input id="create-unit" aria-label="单位" maxLength={20} value={createForm.unit} onChange={(e) => setCreateForm({ ...createForm, unit: e.target.value })} style={fieldStyle} />
          <label htmlFor="create-image-keys">商品图片键（逗号分隔）</label>
          <textarea id="create-image-keys" aria-label="商品图片键（逗号分隔）" value={createForm.imageKeys} onChange={(e) => setCreateForm({ ...createForm, imageKeys: e.target.value })} style={fieldStyle} />
          <label htmlFor="create-report-keys">检测报告键（逗号分隔）</label>
          <textarea id="create-report-keys" aria-label="检测报告键（逗号分隔）" value={createForm.reportKeys} onChange={(e) => setCreateForm({ ...createForm, reportKeys: e.target.value })} style={fieldStyle} />
          {createMessage ? <p role="alert" data-testid="create-product-feedback">{createMessage}</p> : null}
          <button type="submit" disabled={!supplierLoaded || !supplierId || createIntent.phase === 'submitting'}>
            {createIntent.phase === 'submitting' ? '提交中…' : '提交上架'}
          </button>
        </form>
      </Drawer>

      {/* 二次确认:确认前不调用任何写函数;取消保留选中态 */}
      <DangerConfirm
        open={pendingItemIds !== null}
        title={DELIST_TITLE}
        impact={
          <p>
            将下架 {pendingItemIds?.length ?? 0} 件商品。下架后这些商品不可售，并会影响一店一档公示页的展示；
            如需重新售卖需重新上架。
          </p>
        }
        onConfirm={() => {
          void handleConfirmDelist()
        }}
        onCancel={handleCancelDelist}
        confirmText={DELIST_CONFIRM_TEXT}
        submitting={intent.phase === 'submitting'}
      />
    </PageLayout>
  )
}

export default ManageProductsPage
