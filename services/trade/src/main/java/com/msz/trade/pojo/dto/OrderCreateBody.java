package com.msz.trade.pojo.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

/**
 * {@code POST /trade/orders} 请求体（openapi.yaml {@code OrderCreateRequest}，逐字段对齐）。
 *
 * <p><b>为什么是 record</b>：07 号 G-08 禁止 {@code pojo/} 下出现非 static 实例方法，record 的
 * 访问器是编译器派生方法、不参与该规则；DTO 只承载形状，不含业务方法。</p>
 *
 * <p><b>收货信息三项必填（任务 3.1 / Ruling B / design D3）</b>：
 * {@code receiverName} / {@code receiverPhone} / {@code receiverAddress} 是契约 {@code required}
 * 的五项中的三项。<b>缺失语义取「空白即缺失」</b>：{@code null}、空串、纯空白都按缺失处理，
 * 由应用层抛 {@code 400 + 1001}（{@code ErrorCode.PARAM_MISSING}），<b>不落单</b>。</p>
 *
 * <p><b>为什么这里不用 {@code @NotBlank}</b>：Bean Validation 失败在
 * {@code GlobalExceptionHandler} 统一翻 {@code 1002}，而契约与 spec 要求「缺任一项 → {@code 400 + 1001}」。
 * 因此「必填」判定放在应用层（{@code OrderCommandService#create}），本 DTO 只声明长度上限，
 * 超长由 Bean Validation 翻 {@code 1002}（与库列宽 {@code varchar(64/32/255)} 对齐，避免落到 500）。</p>
 *
 * <p><b>{@code seckillVoucher} 的三性校验在应用层</b>（任务 8.2）：携带时由
 * {@code OrderCommandService} 在幂等预占之后、订单落库之前调 PROD 内部核销，校验「一次性 /
 * 未过期 / 与 {@code itemId} 匹配」；<b>缺省即普通下单</b>，行为与 3.1 逐字不变。</p>
 *
 * @param itemId          PROD 商品编号（契约示例 {@code item_20260901001}）
 * @param qty             数量（≥1）
 * @param receiverName    收货人姓名（必填；空白 → 1001；≤64 字符）
 * @param receiverPhone   收货人联系电话（必填；空白 → 1001；≤32 字符；仅买家本人可见）
 * @param receiverAddress 收货地址（必填；空白 → 1001；≤255 字符；仅买家本人可见）
 * @param remark          备注（可选，≤200）
 * @param seckillVoucher  秒杀凭证（可选，≤64；携带时由 8.2 三性校验，缺省即普通下单）
 * @param receiverLng     收货点经度（可选，{@code -180~180}、≤6 位小数；与 {@code receiverLat} 成对）
 * @param receiverLat     收货点纬度（可选，{@code -90~90}、≤6 位小数；与 {@code receiverLng} 成对）
 */
public record OrderCreateBody(
        @NotBlank(message = "itemId 不能为空") String itemId,
        @NotNull(message = "qty 不能为空") @Min(value = 1, message = "qty 必须 ≥ 1") Integer qty,
        @Size(max = 64, message = "receiverName 超长（≤64）") String receiverName,
        @Size(max = 32, message = "receiverPhone 超长（≤32）") String receiverPhone,
        @Size(max = 255, message = "receiverAddress 超长（≤255）") String receiverAddress,
        @Size(max = 200, message = "remark 超长（≤200）") String remark,
        @Size(max = 64, message = "seckillVoucher 超长（≤64）") String seckillVoucher,
        BigDecimal receiverLng,
        BigDecimal receiverLat) {

    /**
     * 不带收货坐标的便捷构造（历史用例 / 普通下单）：等价于「两个坐标都不传」。
     *
     * <p>与契约一致：坐标成对可选、都不传合法（只是不建配送单）。生产反序列化走 record 的规范构造器，
     * 本构造器<b>不</b>参与 JSON 绑定。</p>
     *
     * @param itemId          PROD 商品编号
     * @param qty             数量（≥1）
     * @param receiverName    收货人姓名
     * @param receiverPhone   收货人联系电话
     * @param receiverAddress 收货地址
     * @param remark          备注
     * @param seckillVoucher  秒杀凭证
     */
    public OrderCreateBody(String itemId, Integer qty, String receiverName, String receiverPhone,
                           String receiverAddress, String remark, String seckillVoucher) {
        this(itemId, qty, receiverName, receiverPhone, receiverAddress, remark, seckillVoucher, null, null);
    }
}