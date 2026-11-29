/**
 * 商品详情抽屉(openspec 变更 add-manage-backoffice-pages · 任务 5.1)。
 *
 * 规格与库存的唯一入口:列表契约 `ItemListItem` 既没有 `spec` 也没有库存字段,
 * design.md D8 的裁决是「规格经详情端点按需展示」,库存则由规格端点
 * `GET /prod/items/{itemId}/skus`(`SkuView{skuId,spec,price,stock,available}`,不分页)提供。
 * 本组件因此只在抽屉打开(**选中某一行**)时发起这两个查询:
 * - `useProductDetail(itemId)` 取商品级规格,同一商品在新鲜期内复用缓存;
 * - `useProductSkus(itemId)` 取该商品全部 SKU(规格级 spec / price / stock / available);
 * - 列表渲染期间不发任何逐行请求(禁止 N+1),itemId 为空时两个查询层 `enabled=false`。
 *
 * 售罄呈现(spec Scenario「库存为 0 可辨识」)以服务端 `available === false` 为准,
 * 显示固定标记「售罄」,MUST NOT 空白;`stock` 只作数字展示,不参与售罄推导。
 * 可售 SKU 在状态列显示「可售」(不得留空的 dd),两者同一展示位置、同一样式族。
 * SKU 列表为空时显示「该商品暂无规格」,同样不留空白。
 */
import { DataStateBoundary } from '../../../components/DataStateBoundary'
import { Drawer, designTokens } from '@minsheng/ui'
import type { ProductListItem, ProductSku } from './data'
import { useProductDetail, useProductSkus } from './data'
import {
  PRODUCT_AVAILABLE,
  PRODUCT_SKU_EMPTY,
  PRODUCT_SOLD_OUT,
  formatProductSpec,
  formatSkuStock,
  isSkuSoldOut,
} from './display'

/** 详情字段的布局:两列(名称 / 取值),间距取间距令牌,不写裸数值 */
const FIELD_ROW_STYLE = {
  display: 'grid',
  gridTemplateColumns: 'auto 1fr',
  gap: designTokens.space['2'],
  margin: 0,
} as const

/**
 * 单个 SKU 的字段布局:四组「名称 / 取值」(规格、价格、库存、状态)。
 * 用 8 列网格保证同一行内 dt/dd 成对对齐;间距同样取令牌。
 */
const SKU_ROW_STYLE = {
  display: 'grid',
  gridTemplateColumns: 'auto 1fr auto 1fr auto auto auto auto',
  alignItems: 'center',
  gap: designTokens.space['2'],
  margin: 0,
} as const

/** 状态徽标公共样式(售罄 / 可售同一展示位置与尺寸):色值只取语义令牌 */
const BADGE_STYLE = {
  display: 'inline-block',
  padding: `0 ${designTokens.space['1']}`,
  borderRadius: designTokens.radius.tag,
} as const

/** 售罄标记:浅底 + 深字 */
const SOLD_OUT_BADGE_STYLE = {
  ...BADGE_STYLE,
  color: designTokens.color.error,
  background: designTokens.color.errorBg,
} as const

/** 可售标记:与售罄同一样式族,取成功语义色 */
const AVAILABLE_BADGE_STYLE = {
  ...BADGE_STYLE,
  color: designTokens.color.success,
  background: designTokens.color.successBg,
} as const

export interface ProductSpecDrawerProps {
  /** 当前查看的商品;`null` 表示抽屉关闭 */
  readonly item: ProductListItem | null
  /** 关闭抽屉(选中态由页面保留,关闭不改变列表选择) */
  readonly onClose: () => void
}

/** 商品级规格字段(详情端点);规格缺省显示「规格未填写」 */
function ProductSpecFields({ spec }: { readonly spec: string | null | undefined }) {
  return (
    <dl
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: designTokens.space['3'],
        margin: 0,
      }}
    >
      <div style={FIELD_ROW_STYLE}>
        <dt>规格</dt>
        <dd data-testid="product-spec-value" style={{ margin: 0 }}>
          {formatProductSpec(spec)}
        </dd>
      </div>
    </dl>
  )
}

/**
 * SKU 列表:逐条渲染规格 / 价格 / 库存 / 可售状态。
 *
 * 空数组是合法的「该商品没有规格」,用固定文案呈现,不留空白。
 * 售罄只在 `available === false` 时出现;非售罄 SKU 不渲染该标记(不显示「售罄」)。
 */
function ProductSkuList({ skus }: { readonly skus: readonly ProductSku[] }) {
  if (skus.length === 0) {
    return (
      <p data-testid="product-sku-empty" style={{ margin: 0 }}>
        {PRODUCT_SKU_EMPTY}
      </p>
    )
  }

  return (
    <ul
      data-testid="product-sku-list"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: designTokens.space['3'],
        listStyle: 'none',
        margin: 0,
        padding: 0,
      }}
    >
      {skus.map((sku) => {
        const soldOut = isSkuSoldOut(sku)
        return (
          <li
            key={sku.skuId}
            data-testid="product-sku-row"
            data-sku-id={sku.skuId}
            data-sold-out={soldOut ? 'true' : 'false'}
          >
            <dl style={SKU_ROW_STYLE}>
              <dt>规格</dt>
              <dd data-testid="product-sku-spec" style={{ margin: 0 }}>
                {formatProductSpec(sku.spec)}
              </dd>
              <dt>价格（元）</dt>
              <dd data-testid="product-sku-price" style={{ margin: 0 }}>
                {sku.price}
              </dd>
              <dt>库存</dt>
              <dd data-testid="product-sku-stock" style={{ margin: 0 }}>
                {formatSkuStock(sku.stock)}
              </dd>
              <dt>状态</dt>
              <dd data-testid="product-sku-availability" style={{ margin: 0 }}>
                {soldOut ? (
                  <strong data-testid="product-sku-sold-out" style={SOLD_OUT_BADGE_STYLE}>
                    {PRODUCT_SOLD_OUT}
                  </strong>
                ) : (
                  <strong data-testid="product-sku-available" style={AVAILABLE_BADGE_STYLE}>
                    {PRODUCT_AVAILABLE}
                  </strong>
                )}
              </dd>
            </dl>
          </li>
        )
      })}
    </ul>
  )
}

export function ProductSpecDrawer({ item, onClose }: ProductSpecDrawerProps) {
  // hook 调用顺序恒定:抽屉关闭时 itemId 为空串,查询层 `enabled=false`,不发请求
  const itemId = item?.itemId ?? ''
  const detail = useProductDetail(itemId)
  const skus = useProductSkus(itemId)

  return (
    <Drawer
      open={item !== null}
      onClose={onClose}
      title={item === null ? undefined : `商品详情：${item.name}`}
      testId="product-spec-drawer"
    >
      {item === null ? null : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: designTokens.space['5'],
          }}
        >
          <DataStateBoundary
            state={detail.state}
            label="商品规格"
            testId="product-spec"
            shape={{ rows: 1, columns: 2 }}
            onRetry={detail.retry}
            errorTitle="规格加载失败"
          >
            {(data) => <ProductSpecFields spec={data.item?.spec} />}
          </DataStateBoundary>
          <DataStateBoundary
            state={skus.state}
            label="规格与库存"
            testId="product-sku"
            shape={{ rows: 3, columns: 4 }}
            onRetry={skus.retry}
            errorTitle="规格加载失败"
          >
            {(data) => <ProductSkuList skus={data.skus} />}
          </DataStateBoundary>
        </div>
      )}
    </Drawer>
  )
}

export default ProductSpecDrawer