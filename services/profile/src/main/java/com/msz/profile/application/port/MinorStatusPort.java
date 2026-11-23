package com.msz.profile.application.port;

/**
 * 未成年人标识端口（习惯四权的读侧闸门，任务 4.3 / spec「未成年人返回空」/ R5）。
 *
 * <p><b>为什么是端口而不是本地规则</b>：可信的未成年标识属于身份域（ACC 的出生日期 / 监护关系），
 * 画像服务当前<b>拿不到</b>该事实，也<b>不得</b>自造年龄规则（{@code er.md} §3「未成年人不建行为/购买
 * 画像，仅保留必要实名信息」；R-07 / C7）。因此这里只声明能力：身份域提供可信标识后，把实现接到
 * {@code config/} 的 {@code @Bean} 上即可，应用层与端点无需改动。</p>
 *
 * <p><b>默认实现恒 {@code false}</b>（{@code config/ProfileMinorConfiguration}）：未知不等于未成年，
 * 也不等于成年——只是「本服务还没有可信来源」，因此不改变任何现有返回（与内部读
 * {@code minorFlag=false} 同口径）。</p>
 *
 * <p><b>语义</b>：返回 {@code true} 时，{@code GET /profile/me/habits} 返回空 {@code habits} /
 * {@code factors} 且 {@code personalized=false}，<b>不报错</b>（spec Scenario「未成年人返回空」）。</p>
 */
public interface MinorStatusPort {

    /**
     * 该账户是否已识别为未成年人。
     *
     * @param accountId 账户 ID（ACC {@code account_id}）
     * @return {@code true} = 已识别为未成年人（读路径返回空）；{@code false} = 未识别 / 未知
     */
    boolean isMinor(long accountId);
}