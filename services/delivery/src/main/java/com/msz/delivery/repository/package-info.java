/**
 * 持久化层：MyBatis {@code *Mapper} 接口、仓储实现与持久化支撑类（07 号 §5 第 2 条）。
 *
 * <p>接口名一律以 {@code Mapper} 结尾（G-07）；方法返回 {@code pojo/entity}，不得返回
 * {@code *View} / {@code *Body}（G-18）。四张表的实体落 {@code pojo/entity}，建表脚本为
 * {@code src/main/resources/db/migration/V1__delivery_schema.sql}（er.md v1.3 §6 / §7）。</p>
 *
 * <p><b>本期单表</b>（design D5 / er.md §5.2、§5.3）：物理表就是 {@code delivery_order} /
 * {@code delivery_order_event} / {@code delivery_track} / {@code delivery_track_anchor}，表名不带
 * {@code _YYYYMM} 后缀、运行期<b>不注册</b> {@code MonthlyShardingInterceptor}；Mapper 方法保留
 * {@code @ShardingKey(businessKeyField = "orderId", createdAtField = "createdAt")} 声明，启用分表时
 * 只改路由开关、不改列定义与接口形态（{@code _common} 无 {@code orderCreatedAtField} 属性，
 * er.md 的 {@code orderCreatedAt} 落为 {@code createdAtField}）。</p>
 *
 * <p>本包内容：{@code DeliveryOrderMapper} / {@code DeliveryOrderEventMapper} /
 * {@code DeliveryTrackMapper} / {@code DeliveryTrackAnchorMapper}（一表一个）+
 * {@link com.msz.delivery.repository.DeliveryOrderEventRepository}（事件<b>只增不改</b>的仓储：
 * 只有 append 与读取，无 update/delete）+ 对应的 Mapper 级真库用例。</p>
 */
package com.msz.delivery.repository;