/**
 * VIP 折扣：半价优惠，并可增加积分。
 */
public class VIPDiscount implements Discount {
    @Override
    public void calculate(double price) {
        System.out.println("增加积分！");
        System.out.println("折后价为：" + price * 0.5);
    }
}
