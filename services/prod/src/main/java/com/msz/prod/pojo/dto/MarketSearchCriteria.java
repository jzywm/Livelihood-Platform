package com.msz.prod.pojo.dto;

/**
 * 选品广场检索入参（query 参数承载，不是 {@code @RequestBody}，故不受 G-10 的 Body/Request 后缀约束）。
 *
 * <p>字段与 {@code openapi.yaml} 的 {@code GET /prod/items} 参数一一对应：{@code page} /
 * {@code pageSize} 交给 {@code PageResult} 夹紧；{@code priceMin} / {@code priceMax} 保持
 * <b>字符串</b>入参（契约即 string），由用例按 {@code decimal(18,2)} 解析为 {@code BigDecimal}，
 * 不转 {@code double}；{@code lng} / {@code lat} / {@code distanceKm} 为契约既有参数，但
 * {@code item} 表无坐标列，本组只接受不参与筛选（见任务 6.2 的接口说明）。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 *
 * @param page       页码（缺省 1，由 {@code PageResult} 夹紧）
 * @param pageSize   每页条数（缺省 20，上限 100，由 {@code PageResult} 夹紧）
 * @param category   品类精确筛选（可空）
 * @param creditMin  供应商信用分下限（0~100，可空）
 * @param traceFull  仅溯源完整（C-09 后 {@code traceComplete} 恒 false，见用例说明）
 * @param priceMin   价格下限（元，字符串小数）
 * @param priceMax   价格上限（元，字符串小数）
 * @param keyword    商品名关键词（可空）
 * @param sortBy     排序维度白名单：CREDIT / TRACE / PRICE / PRAISE
 * @param sortOrder  排序方向白名单：ASC / DESC（缺省 DESC）
 * @param lng        当前经度（契约参数；本服务无坐标数据源，不参与筛选）
 * @param lat        当前纬度（同上）
 * @param distanceKm 距地半径（同上）
 */
public record MarketSearchCriteria(
        Integer page,
        Integer pageSize,
        String category,
        Double creditMin,
        Boolean traceFull,
        String priceMin,
        String priceMax,
        String keyword,
        String sortBy,
        String sortOrder,
        Double lng,
        Double lat,
        Double distanceKm) {
}