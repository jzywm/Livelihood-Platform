package com.msz.cred.pojo.entity;

import java.time.LocalDateTime;

/**
 * {@code price_list} 行载体（`er.md` §6.3，版本留痕、只增不改）：8 列逐条对齐，
 * 字段名 = 列名 camelCase。
 *
 * <p><b>JSON 列</b>：{@code items} 以 {@link String} 承载 JSON 文本
 * （条目 {@code [{name, spec, unit, price}]}；{@code price} 元按字符串小数输出，
 * design「JSON 列在 MyBatis 中按字符串往返」）。</p>
 *
 * <p><b>版本</b>：{@code version} 是对外的乐观锁版本号（不匹配 → 3007），
 * 主键 {@code price_list_id} 才是一次写入的物理行标识。</p>
 *
 * <p><b>无密文列</b>：价目表无敏感数据（`er.md` §7.3「安全」），故无 {@link Encrypted} 标注。</p>
 *
 * <p><b>无业务方法</b>：仅属性访问器（G-08 对 pojo/entity 的口径）。</p>
 */
public class PriceList {

    /** {@code price_list_id}：bigint UNSIGNED 主键，雪花 ID。 */
    private long priceListId;
    /** {@code merchant_id}：所属商户。 */
    private long merchantId;
    /** {@code version}：乐观锁版本号（int UNSIGNED），同商户版本唯一。 */
    private Integer version;
    /** {@code items}：价目条目数组，JSON 文本。 */
    private String items;
    /** {@code status}：{@code PriceStatus} 字面量 {@code DRAFT/PUBLISHED/DISPUTED}。 */
    private String status;
    /** {@code updated_by}：更新人（经营端账号）。 */
    private long updatedBy;
    /** {@code created_at}：版本生效时间。 */
    private LocalDateTime createdAt;
    /** {@code updated_at}：更新时间（留痕）。 */
    private LocalDateTime updatedAt;

    public long getPriceListId() {
        return priceListId;
    }

    public void setPriceListId(long priceListId) {
        this.priceListId = priceListId;
    }

    public long getMerchantId() {
        return merchantId;
    }

    public void setMerchantId(long merchantId) {
        this.merchantId = merchantId;
    }

    public Integer getVersion() {
        return version;
    }

    public void setVersion(Integer version) {
        this.version = version;
    }

    public String getItems() {
        return items;
    }

    public void setItems(String items) {
        this.items = items;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public long getUpdatedBy() {
        return updatedBy;
    }

    public void setUpdatedBy(long updatedBy) {
        this.updatedBy = updatedBy;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(LocalDateTime updatedAt) {
        this.updatedAt = updatedAt;
    }
}