/**
 * 领域支撑类型：领域异常等无框架依赖的极薄支撑（07 号 §1.1）。
 *
 * <p>本包只放「异常载体」这一类跨层共用的薄类型，不承载业务规则；
 * 业务码只取 {@code com.msz.common.api.ErrorCode} 常量。</p>
 */
package com.msz.trade.domain.support;