package com.msz.trade.pojo.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * {@code POST /trade/orders} 请求体（openapi.yaml {@code OrderCreateRequest}，逐字段对齐）。
 *
 * <p><b>为什么是 record</b>：07 号 G-08 禁止 {@code pojo/} 下出现非 static 实例方法，record 的
 * 访问器是编译器派生方法、不参与该规则；DTO 只承载形状，不含业务方法。</p>
 *
 * <p><b>校验边界</b>：{@code itemId} 非空、{@code qty ≥ 1}（契约 {@code minimum: 1}）、
 * {@code remark ≤ 200}（契约 {@code maxLength: 200}，也是库列宽度）、{@code seckillVoucher ≤ 64}。
 * 违反 Bean Validation → {@code 1002}（{@code GlobalExceptionHandler} 既有映射）。
 *
 * <p><b>{@code seckillVoucher} 的三性校验在应用层</b>（任务 8.2）：携带时由
 * {@code OrderCommandService} 在幂等预占之后、订单落库之前调 PROD 内部核销，校验「一次性 /
 * 未过期 / 与 {@code itemId} 匹配」；<b>缺省即普通下单</b>，行为与 3.1 逐字不变。
 * 本 DTO 只做长度约束（{@code ≤64}），不做业务判定。</p>
 *
 * @param itemId         PROD 商品编号（契约示例 {@code item_20260901001}）
 * @param qty            数量（≥1）
 * @param remark         备注（可选，≤200）
 * @param seckillVoucher 秒杀凭证（可选，≤64；携带时由 8.2 三性校验，缺省即普通下单）
 */
public record OrderCreateBody(
        @NotBlank(message = "itemId 不能为空") String itemId,
        @NotNull(message = "qty 不能为空") @Min(value = 1, message = "qty 必须 ≥ 1") Integer qty,
        @Size(max = 200, message = "remark 超长（≤200）") String remark,
        @Size(max = 64, message = "seckillVoucher 超长（≤64）") String seckillVoucher) {
}