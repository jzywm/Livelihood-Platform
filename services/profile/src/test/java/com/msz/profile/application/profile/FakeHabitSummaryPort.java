package com.msz.profile.application.profile;

import com.msz.profile.application.port.HabitSummaryCommand;
import com.msz.profile.application.port.HabitSummaryPort;
import com.msz.profile.pojo.bo.HabitSummaryResult;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;

/**
 * {@link HabitSummaryPort} 的测试替身：按排队顺序返回预置结论或抛预置异常，并记录每次收到的请求。
 *
 * <p>用来验证「PROFILE 只存不算」：用例<b>不</b>让替身算任何东西，只回放 AICORE 契约形状的结论
 * （含 {@code hab_} / {@code fac_} 业务号、{@code sampleSource}、{@code isEmpty}），
 * 从而把「覆盖写 / 原样发号 / 失败保留上一版」的断言聚焦在 PROFILE 侧。</p>
 */
public class FakeHabitSummaryPort implements HabitSummaryPort {

    /** 排队的结果：{@link HabitSummaryResult} 或 {@link RuntimeException}（抛出去）。 */
    private final Deque<Object> responses = new ArrayDeque<>();

    /** 每次调用收到的请求（按调用顺序）。 */
    public final List<HabitSummaryCommand> requests = new ArrayList<>();

    /** 追加一个成功响应。 */
    public FakeHabitSummaryPort respond(HabitSummaryResult result) {
        responses.add(result);
        return this;
    }

    /** 追加一个要抛出的异常（模拟 AICORE 超时 / 5xx / 响应不合法）。 */
    public FakeHabitSummaryPort fail(RuntimeException failure) {
        responses.add(failure);
        return this;
    }

    /** 已收到的请求数（断言「租约竞争时只有一个执行者」「无数据时不调 AICORE」用）。 */
    public int calls() {
        return requests.size();
    }

    /** 最后一次收到的请求。 */
    public HabitSummaryCommand lastRequest() {
        return requests.get(requests.size() - 1);
    }

    @Override
    public HabitSummaryResult summarize(HabitSummaryCommand request) {
        requests.add(request);
        Object next = responses.poll();
        if (next == null) {
            throw new IllegalStateException("FakeHabitSummaryPort 没有更多预置响应");
        }
        if (next instanceof RuntimeException failure) {
            throw failure;
        }
        return (HabitSummaryResult) next;
    }
}