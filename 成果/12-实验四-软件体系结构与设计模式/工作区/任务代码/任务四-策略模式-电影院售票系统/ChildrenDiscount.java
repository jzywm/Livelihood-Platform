/**
 * 儿童折扣：减免 10 元。
 */
public class ChildrenDiscount implements Discount {
    @Override
    public void calculate(double price) {
        System.out.println("折后价为：" + (price - 10));
    }
}
