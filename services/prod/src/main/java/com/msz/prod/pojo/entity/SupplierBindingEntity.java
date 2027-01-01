package com.msz.prod.pojo.entity;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * {@code supplier_binding} 行载体（er.md §6.7 数据字典 / §7.7 表设计说明书，不分片）。
 *
 * <p><b>账户 → 供应商多对一</b>：{@code accountId} 直接作主键（取自 ACC 账户号，本服务不发号），
 * 一个账户只对应一个供应商；{@code supplierId} 是普通索引 {@code idx_supplier_id}（不唯一），
 * 同一供应商可由多个账户管理。{@code status} 两值 {@code ACTIVE}/{@code DISABLED} 以字符串承载，
 * {@code DISABLED} 视为未绑定（越权按 2002），解绑置状态、不删行。</p>
 *
 * <p><b>取货点三列</b>（{@code pickup_detail} / {@code pickup_lng} / {@code pickup_lat}，
 * V4 迁移追加）：运维登记时写入，本服务<b>只读不生成</b>；三列全空或部分为空都表示「未登记」，
 * 由用例层（{@code application/supplier/SupplierPickupQuery}）判为 {@code pickup=null}，
 * 不在这里用 {@code 0} / 空串兜底（design D1）。</p>
 *
 * <p><b>信用主体号权威映射</b>（{@code cred_subject_id varchar(64) NULL}，V6 迁移追加，P-66 方案②）：
 * 登记方（初始化/运维脚本）写入，是「供应商号 → CRED 主体号」的<b>唯一权威映射</b>；
 * {@code null} / 空白表示无映射，解析点 fail-closed 按无信用分降级，不得由账户号推断拼接。</p>
 *
 * <p>本类只有属性访问器、无业务方法（G-08 / C-1）。</p>
 */
public class SupplierBindingEntity {

    /** ACC 账户号（与 favorite/inquiry.account_id 同类型同语义），主键。 */
    private long accountId;

    /** 供应商编号（{@code s_} 前缀，多对一）。 */
    private String supplierId;

    /** 绑定状态：ACTIVE / DISABLED，默认 ACTIVE。 */
    private String status;

    /** 绑定登记时间。 */
    private Instant createdAt;

    /** 最近更新时间（状态变更留痕）。 */
    private Instant updatedAt;

    /**
     * 取货点详址（{@code pickup_detail varchar(200) NULL}，{@code er.md} §6.7，V4 迁移追加）。
     *
     * <p><b>未登记即空</b>：{@code null} 表示运维尚未登记取货点，不得用空串或占位文本冒充。</p>
     */
    private String pickupDetail;

    /**
     * 取货点经度（{@code pickup_lng decimal(10,6) NULL}，{@code er.md} §6.7）。
     *
     * <p><b>用 {@link BigDecimal} 而非 {@code double}</b>：{@code decimal(10,6)} 的 6 位小数
     * 必须逐字保住（{@code 114.511000} 不能变成 {@code 114.511}），{@code double} 中转会丢精度；
     * {@code null} 表示未登记，<b>不是</b>经度 {@code 0}。</p>
     */
    private BigDecimal pickupLng;

    /** 取货点纬度（{@code pickup_lat decimal(10,6) NULL}，{@code er.md} §6.7）；{@code null} 表示未登记。 */
    private BigDecimal pickupLat;

    /**
     * 信用主体号权威映射（{@code cred_subject_id varchar(64) NULL}，{@code er.md} §6.7，V6 迁移追加）。
     *
     * <p><b>唯一权威映射</b>：登记方写入 CRED 认可的主体号（如 {@code m_2004}）；{@code null}
     * 表示尚未登记，解析点 {@code CredSubjectResolver} 按无信用分降级，不得推断拼接。</p>
     */
    private String credSubjectId;

    public long getAccountId() {
        return accountId;
    }

    public void setAccountId(long accountId) {
        this.accountId = accountId;
    }

    public String getSupplierId() {
        return supplierId;
    }

    public void setSupplierId(String supplierId) {
        this.supplierId = supplierId;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Instant updatedAt) {
        this.updatedAt = updatedAt;
    }

    public String getPickupDetail() {
        return pickupDetail;
    }

    public void setPickupDetail(String pickupDetail) {
        this.pickupDetail = pickupDetail;
    }

    public BigDecimal getPickupLng() {
        return pickupLng;
    }

    public void setPickupLng(BigDecimal pickupLng) {
        this.pickupLng = pickupLng;
    }

    public BigDecimal getPickupLat() {
        return pickupLat;
    }

    public void setPickupLat(BigDecimal pickupLat) {
        this.pickupLat = pickupLat;
    }

    public String getCredSubjectId() {
        return credSubjectId;
    }

    public void setCredSubjectId(String credSubjectId) {
        this.credSubjectId = credSubjectId;
    }
}
