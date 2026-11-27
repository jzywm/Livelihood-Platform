/**
 * 商品详情抽屉(openspec 变更 add-manage-backoffice-pages · 任务 5.1)。
 *
 * 规格的唯一入口:列表契约 `ItemListItem` 没有 `spec`,design.md D8 的裁决是
 * 「规格经详情端点按需展示」。本组件只在抽屉打开(**选中某一行**)时调用
 * `useProductDetail(itemId)`,同一商品在新鲜期内复用查询缓存,因此:
 * - 列表渲染期间不发任何详情请求(禁止逐行 N 次请求);
 * - 点「详情」才发一次,换商品按新 `itemId` 各取一次;
 * - 详情端点没有 `spec` 或值为空时显示「规格未填写」,不显示空白。
 *
 * 库存同样没有数据源(列表与详情契约都没有库存字段),抽屉里与列表列一致地
 * 明确标注「库存信息暂不可用（契约未提供）」,不用 0 / 占位数字冒充。
 */
import { DataStateBoundary } from '../../../components/DataStateBoundary'
import { Drawer, designTokens } from '@minsheng/ui'
import type { ProductListItem } from './data'
import { useProductDetail } from './data'
import { PRODUCT_STOCK_UNAVAILABLE, formatProductSpec } from './display'

/** 详情字段的布局:两列(名称 / 取值),间距取间距令牌,不写裸数值 */
const FIELD_ROW_STYLE = {
  display: 'grid',
  gridTemplateColumns: 'auto 1fr',
  gap: designTokens.space['2'],
  margin: 0,
} as const

export interface ProductSpecDrawerProps {
  /** 当前查看的商品;`null` 表示抽屉关闭 */
  readonly item: ProductListItem | null
  /** 关闭抽屉(选中态由页面保留,关闭不改变列表选择) */
  readonly onClose: () => void
}

/** 规格与库存两个字段:库存恒为缺口标注,规格按详情返回值展示 */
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
      <div style={FIELD_ROW_STYLE}>
        <dt>库存</dt>
        <dd data-testid="product-stock-value" style={{ margin: 0 }}>
          {PRODUCT_STOCK_UNAVAILABLE}
        </dd>
      </div>
    </dl>
  )
}

export function ProductSpecDrawer({ item, onClose }: ProductSpecDrawerProps) {
  // hook 调用顺序恒定:抽屉关闭时 itemId 为空串,查询层 `enabled=false`,不发请求
  const detail = useProductDetail(item?.itemId ?? '')

  return (
    <Drawer
      open={item !== null}
      onClose={onClose}
      title={item === null ? undefined : `商品详情：${item.name}`}
      testId="product-spec-drawer"
    >
      {item === null ? null : (
        <DataStateBoundary
          state={detail.state}
          label="商品规格"
          testId="product-spec"
          shape={{ rows: 2, columns: 2 }}
          onRetry={detail.retry}
          errorTitle="规格加载失败"
        >
          {(data) => <ProductSpecFields spec={data.item?.spec} />}
        </DataStateBoundary>
      )}
    </Drawer>
  )
}

export default ProductSpecDrawer