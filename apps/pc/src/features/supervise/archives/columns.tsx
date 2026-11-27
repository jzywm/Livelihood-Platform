/**
 * 核验列表列定义 —— openspec 变更 add-supervise-pages · 任务 1.1 / 1.2。
 *
 * 口径:
 * - 列只声明 `@minsheng/ui` 的列 DSL(`DataColumn`),不接触底层表格库,也不写列宽 /
 *   排序等文档未定的取值(design 未给列宽与排序列,故一律缺省,由表格自适应);
 * - 文本列 / 日期列用既有工厂,空值占位符口径与全站一致;
 * - 证照状态列用本组的 `CertStatusBadge`(临期 / 过期以对应语义档位呈现);
 * - 异常标记列逐条渲染标签;`anomalyTags` 缺省或空数组时渲染文本占位符,不渲染空标签容器
 *   (单元格留白与「没有异常」在界面上不可辨,占位符与文本列同口径);
 * - 列标题取自契约字段语义(`MerchantAuditItem` 的字段说明),不自造业务名词。
 */
import { TEXT_PLACEHOLDER, createDateColumn, createTextColumn } from '@minsheng/ui'
import type { DataColumn } from '@minsheng/ui'
import { AnomalyTags } from './AnomalyTags'
import { CertStatusBadge } from './CertStatusBadge'
import type { MerchantAuditItem } from './data'

/**
 * 核验列表的六列(顺序即呈现顺序):
 * 商户名称 / 行业 / 证照状态 / 信用分 / 异常标记 / 更新时间。
 */
export function createMerchantAuditColumns(): DataColumn<MerchantAuditItem>[] {
  return [
    createTextColumn<MerchantAuditItem>({
      key: 'name',
      title: '商户名称',
      getValue: (item) => item.name,
    }),
    createTextColumn<MerchantAuditItem>({
      key: 'industry',
      title: '行业',
      getValue: (item) => item.industry,
    }),
    {
      key: 'certStatus',
      title: '证照状态',
      // 契约必填枚举:徽章文案与档位只来自 certStatus.ts 的映射
      render: (item) => <CertStatusBadge status={item.certStatus} />,
    },
    createTextColumn<MerchantAuditItem>({
      key: 'creditScore',
      title: '信用分',
      // 数值列:右对齐 + 等宽数字(列 DSL 的统一口径),不在此自定义分档阈值
      numeric: true,
      getValue: (item) => item.creditScore,
    }),
    {
      key: 'anomalyTags',
      title: '异常标记',
      // 空数组不渲染空标签容器;单元格用文本占位符保持与其余列同一口径
      render: (item) => {
        const tags = item.anomalyTags ?? []
        return tags.length === 0 ? TEXT_PLACEHOLDER : <AnomalyTags tags={tags} />
      },
    },
    createDateColumn<MerchantAuditItem>({
      key: 'updatedAt',
      title: '更新时间',
      // 契约 `updatedAt` 为 UTC ISO 8601;格式化只经 shared 的 formatDate(东八区 YYYY-MM-DD)
      getValue: (item) => item.updatedAt,
    }),
  ]
}