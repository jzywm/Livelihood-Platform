/**
 * 学生折扣：凭学生证享受 8 折优惠。
 */
public class StudentDiscount implements Discount {
    @Override
    public void calculate(double price) {
        System.out.println("折后价为：" + price * 0.8);
    }
}
