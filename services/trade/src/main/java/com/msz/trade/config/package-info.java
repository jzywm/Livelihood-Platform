/**
 * 装配层：{@code @Configuration} / {@code @ConfigurationProperties}（07 号 §2.10 / G-15）。
 *
 * <p>本组（任务 2.2）新建该顶层包，落 MyBatis + 月表路由的装配：
 * {@code TradeShardingConfiguration}（两个 {@code MonthlyShardingInterceptor} + 一个
 * {@code SqlSessionFactory} + 4 个 Dao Bean）。任何包都不得 import {@code config}（依赖单向）。</p>
 */
package com.msz.trade.config;