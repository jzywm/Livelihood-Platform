/**
 * 电影票（策略模式中的上下文 Context）：持有票价与折扣策略。
 */
public class MovieTicket {
    private double price;
    private Discount discount;

    public void setPrice(double price) {
        this.price = price;
    }

    /**
     * 获取票价：已设置折扣策略时，触发策略计算并输出折后价。
     * 类图规定 Discount.calculate(double price) 返回 void，折后价由具体策略输出；
     * 本方法返回票面原价。
     *
     * @return 票面原价
     */
    public double getPrice() {
        if (discount == null) {
            System.out.println("折后价为：" + price);
            return price;
        }
        discount.calculate(price);
        return price;
    }

    public void setDiscount(Discount discount) {
        this.discount = discount;
    }
}
