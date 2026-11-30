package com.msz.trade.application.port;

/**
 * CRED 评分事件上报端口（任务 5.2；design D11 的 CRED 行；联调口径 C-13）。
 *
 * <p><b>被调契约</b>：{@code POST /cred/score/events}（服务端间直连，<b>不是</b> Bearer），
 * 报文六字段全必填：{@code subjectId} / {@code subjectType} / {@code eventType} /
 * {@code points} / {@code source} / {@code bizId}。本端口的实现固定
 * {@code source=TRADE}、{@code eventType=TRADE_REVIEW}（C-13 的 TRADE 口径），
 * {@code bizId} 由调用方给互评号（幂等键，重复 {@code bizId} 由 CRED 按幂等处理、不二次计分）。</p>
 *
 * <p><b>失败语义 = best-effort</b>（design D11 / spec「CRED 不可用不阻断」）：实现
 * <b>捕获全部异常</b>、记 WARN 日志、<b>绝不向上抛</b>——互评是既成事实，信用分可后补，
 * 上报失败不得回滚互评、不得让互评接口返回 {@code 5xx}（口径 {@code P-25}）。</p>
 *
 * <p>实现落 {@code infrastructure/client/CredScoreClient}，由 {@code config/} 装配。</p>
 */
public interface CredScorePort {

    /**
     * 上报一条交易互评评分事件（best-effort，永不抛异常）。
     *
     * @param cmd 评分事件命令（{@code bizId} 取互评号）
     */
    void publishReviewScore(ReviewScoreCommand cmd);
}
