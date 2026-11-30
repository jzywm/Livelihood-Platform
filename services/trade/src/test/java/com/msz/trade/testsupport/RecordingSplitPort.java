package com.msz.trade.testsupport;

import com.msz.trade.application.port.SplitCommand;
import com.msz.trade.application.port.SplitPort;
import com.msz.trade.application.port.SplitResult;
import java.util.ArrayList;
import java.util.List;

/**
 * 记录型分账端口替身（任务 4.1 / Ruling 3）：断言「验收通过 → 分账出口被调用」，
 * 并返回「未执行」（与生产桩一致，不阻断主流程）。
 *
 * <p>与 {@link FailingSplitPort} 互补：一个用来断言调用次数与金额，一个用来断言异常被吞掉。</p>
 */
public final class RecordingSplitPort implements SplitPort {

    private final List<SplitCommand> commands = new ArrayList<>();

    @Override
    public SplitResult execute(SplitCommand cmd) {
        commands.add(cmd);
        return new SplitResult(false, "分账未执行（测试替身）");
    }

    /** 已记录的分账命令（按调用顺序）。 */
    public List<SplitCommand> commands() {
        return List.copyOf(commands);
    }

    /** 清空调用记录（同一 Spring 上下文里逐用例复用替身 Bean 时调用）。 */
    public void reset() {
        commands.clear();
    }
}