/**
 * 折扣策略接口（策略模式中的抽象策略）。
 * 类图规定 calculate(double price) 返回 void，折后价由具体策略在方法内输出。
 */
public interface Discount {
    /**
     * 按当前折扣策略计算折后价并输出。
     *
     * @param price 原价
     */
    void calculate(double price);
}
