package com.msz.profile.pojo.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * 内部读契约的 POST 报文（{@code POST /profile/internal/profile}，任务 6.1；design D4）。
 *
 * <p><b>两个入参名并存（父 agent 裁决 R2 / C-14 兼容期口径）</b>：规范字段是 camelCase 的
 * {@code accountId}，ASSIST 现状发的是 {@code account_id}；本 DTO 用两个独立属性分别承接，
 * 以便应用层判断「两者同时出现且值不同 → 400」（若用一个属性 + {@code @JsonAlias}，两个键会
 * 静默覆盖、无法发现冲突）。</p>
 *
 * <p><b>名字映射</b>：Java 属性名保持 camelCase（{@code accountId} / {@code accountIdSnake}），
 * 靠 {@link JsonProperty} 把第二个属性绑到 JSON 的 {@code account_id}；响应侧<b>只有</b> camelCase，
 * 不把 {@code account_id} 回显出去。</p>
 *
 * <p>两个字段都可选（XML/JSON 语义上的「未提供」），缺省校验在应用层：都给 → 400 + 1001；
 * 都给且不同 → 400 + 1002。record 无实例方法，符合 pojo/dto 的 G-08 口径。</p>
 *
 * @param accountId      规范字段（服务端间调用方传入，不接受客户端自报）
 * @param accountIdSnake 兼容字段（等价于 {@code accountId}，兼容期结束后移除）
 */
public record InternalProfileRequest(
        @JsonProperty("accountId") String accountId,
        @JsonProperty("account_id") String accountIdSnake) {
}