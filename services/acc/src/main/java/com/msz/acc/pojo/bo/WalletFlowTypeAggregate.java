package com.msz.acc.pojo.bo;

import java.math.BigDecimal;

/**
 * 钱包汇总 SQL 聚合行：按 {@code type + direction} 分组返回笔数与金额合计。
 *
 * <p>供 {@link com.msz.acc.repository.WalletFlowMapper#aggregateByAccountAndRangeTables}
 * 一次 UNION ALL 聚合查询使用，避免服务层逐月表加载全部流水后在 Java 内累加。</p>
 */
public class WalletFlowTypeAggregate {

    /** 流水类型（PAYROLL/SERVICE_FEE/SPLIT/REFUND/OTHER）。 */
    private String type;
    /** 资金方向（IN/OUT）。 */
    private String direction;
    /** 该类型与方向的笔数。 */
    private long flowCount;
    /** 该类型与方向的金额合计。 */
    private BigDecimal amountSum;

    public String getType() {
        return type;
    }

    public void setType(String type) {
        this.type = type;
    }

    public String getDirection() {
        return direction;
    }

    public void setDirection(String direction) {
        this.direction = direction;
    }

    public long getFlowCount() {
        return flowCount;
    }

    public void setFlowCount(long flowCount) {
        this.flowCount = flowCount;
    }

    public BigDecimal getAmountSum() {
        return amountSum;
    }

    public void setAmountSum(BigDecimal amountSum) {
        this.amountSum = amountSum;
    }
}
