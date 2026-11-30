package com.msz.trade.testsupport;

import com.msz.trade.application.port.SeckillVoucherCommand;
import com.msz.trade.application.port.SeckillVoucherPort;
import com.msz.trade.application.port.SeckillVoucherResult;
import java.util.ArrayList;
import java.util.List;

/**
 * 记录型秒杀凭证端口替身（任务 8.2 的应用层用例）：记录每次核销请求，并按预置结果返回。
 *
 * <p>默认结果故意用一个<b>与测试商品不匹配</b>的 {@code itemId}，迫使用例显式
 * {@link #returning(SeckillVoucherResult)} 声明「匹配」；忘记声明时用例会得到 3007 而不是
 * 静默通过（三性校验的匹配分支必须被真实走过）。</p>
 */
public final class RecordingSeckillVoucherPort implements SeckillVoucherPort {

    private final List<SeckillVoucherCommand> commands = new ArrayList<>();

    private SeckillVoucherResult result =
            new SeckillVoucherResult("act_unset", "item_unset", 1);

    /** 预置下一次（及之后）核销的返回结果。 */
    public RecordingSeckillVoucherPort returning(SeckillVoucherResult nextResult) {
        this.result = nextResult;
        return this;
    }

    @Override
    public SeckillVoucherResult consume(SeckillVoucherCommand command) {
        commands.add(command);
        return result;
    }

    /** 已收到的核销请求（按调用顺序）。 */
    public List<SeckillVoucherCommand> commands() {
        return List.copyOf(commands);
    }

    /** 核销调用次数（「同键重放不二次核销」断言用）。 */
    public int consumeCount() {
        return commands.size();
    }
}