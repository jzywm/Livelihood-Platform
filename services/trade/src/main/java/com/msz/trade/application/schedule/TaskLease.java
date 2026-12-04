package com.msz.trade.application.schedule;

import java.time.Duration;

/**
 * 调度任务租约抽象（design D4；父裁决 G5）：<b>抢到才跑、跑完释放、过期可接管</b>。
 *
 * <p><b>为什么需要它</b>：{@code @Scheduled} 在每个副本上都会触发；两个实例同时扫描同一批过期订单
 * 虽然靠「条件更新 0 行即跳过」不会写坏数据，但会重复打库、重复记「已跳过」日志。租约让同一时刻
 * 至多一个实例真正执行，第二层仍由条件更新兜底（design Risks：「DB 租约在极端并发下可能双执行
 * → 状态推进走条件更新，双执行只会影响 0 行」）。</p>
 *
 * <p><b>为什么不用 Redis {@code SETNX}</b>：本机与 CI 都没有 Redis（6379 不通），Redis 租约会让门禁
 * 跑不起来、只能靠 mock 自证；数据库租约与「条件更新推进状态」同源，一套依赖即可验证
 * （design D4 原文，备选 Redis / XXL-JOB 均被否）。</p>
 *
 * <p><b>接口契约</b>：{@link #tryAcquire} 必须<b>只在真正拿到租约时</b>返回 {@code true}
 * ——同任务的并发调用至多一个为 {@code true}，且「自己的租约还没过期」重复调用可以继续为
 * {@code true}（续租）；{@link #release} 只释放自己的租约，释放失败不得抛异常打断调用方
 * （释放失败最多让租约挂到过期，由下一个实例接管）。</p>
 */
public interface TaskLease {

    /**
     * 尝试抢占（或续租）一个任务租约。
     *
     * @param taskName 任务名（租约身份，同一任务全局至多一行）
     * @param holder   持有者（实例标识，{@code trade.instance-id}；多副本必须互不相同）
     * @param ttl      租约存活时长（必须为正；到期即可被其它实例接管）
     * @return {@code true} = 本次抢到/续租成功，可以执行任务；{@code false} = 其它实例持有且未过期
     */
    boolean tryAcquire(String taskName, String holder, Duration ttl);

    /**
     * 释放自己的任务租约（跑完即释放，让下一轮/其它实例立刻可抢）。
     *
     * @param taskName 任务名
     * @param holder   持有者（只释放自己的，不误删已被接管的行）
     */
    void release(String taskName, String holder);
}