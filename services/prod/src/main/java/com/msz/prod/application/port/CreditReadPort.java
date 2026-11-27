package com.msz.prod.application.port;

import java.util.Optional;

/**
 * CRED 只读端口（C-10）：PROD 侧取信用分与红黑榜的<b>唯一抽象</b>，实现落
 * {@code infrastructure/client}（任务 10.1），由 {@code config/OutboundClientConfiguration} 装配。
 *
 * <p><b>只读约束</b>：本端口只声明读取方法，<b>不写对方</b>（CRED 是信用数据的唯一权威，PROD 无写入口）、
 * <b>不落权威数据副本</b>（不做本地画像、不建信用表；短 TTL 只读缓存由消费方按 {@code er.md} 口径决定）；
 * 返回值只用于渲染信用标签，<b>结果不改写商品终态</b>（R-05/C8：AI 只标记不决策，信用分也不改状态）。</p>
 *
 * <p><b>字段映射</b>（唯一实现见 {@link CreditProfile#fromSource(double, java.util.List)} 与
 * {@link RedBlackStatus#fromListType(String)}）：{@code score} → {@code creditScore}、
 * {@code dims} → {@code creditDims}、{@code RedBlackItem.listType} → {@code redblackStatus}，
 * 红黑榜无记录映射 {@link RedBlackStatus#NONE}。</p>
 *
 * <p><b>失败语义</b>（由实现翻译，端口不定义异常码）：CRED {@code 404}（主体无信用分记录）返回
 * {@link Optional#empty()}，由读接口按「无信用分」降级且不阻断列表；超时 / 熔断按依赖失败上抛，
 * 由 {@code GlobalExceptionHandler} 统一翻 {@code 504} + {@code 5002}。</p>
 */
public interface CreditReadPort {

    /**
     * 按主体号取信用分与信用构成（CRED {@code GET /cred/scores/{subjectId}}）。
     *
     * @param subjectId 主体号（供应商 {@code s_} 前缀）
     * @return 信用快照；CRED 明确「无该主体记录」时返回 {@link Optional#empty()}（不伪造分数）
     */
    Optional<CreditProfile> findCreditProfile(String subjectId);

    /**
     * 按主体取红黑榜状态（CRED {@code GET /cred/redblack} 的 {@code RedBlackItem.listType}）。
     *
     * @param subjectId 主体号
     * @return {@link RedBlackStatus#RED} / {@link RedBlackStatus#BLACK}；<b>无记录返回
     *         {@link RedBlackStatus#NONE}</b>
     */
    RedBlackStatus findRedBlackStatus(String subjectId);
}