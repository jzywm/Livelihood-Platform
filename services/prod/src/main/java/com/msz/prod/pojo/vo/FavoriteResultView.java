package com.msz.prod.pojo.vo;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 收藏受理响应（契约 {@code FavoriteResult}）：只含 {@code favoriteId}。
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record FavoriteResultView(String favoriteId) {
}