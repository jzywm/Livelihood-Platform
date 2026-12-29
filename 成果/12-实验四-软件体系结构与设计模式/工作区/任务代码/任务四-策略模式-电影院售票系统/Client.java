/**
 * 客户端：使用策略模式演示学生票与 VIP 票的票价计算。
 */
public class Client {
    public static void main(String[] args) {
        MovieTicket ticket = new MovieTicket();

        // 学生票：原价 50 元，凭学生证 8 折，折后价 40.0 元
        ticket.setPrice(50);
        ticket.setDiscount(new StudentDiscount());
        ticket.getPrice();

        System.out.println("----------------");

        // VIP 票：原价 50 元，半价折后 25.0 元，同时增加积分
        ticket.setPrice(50);
        ticket.setDiscount(new VIPDiscount());
        ticket.getPrice();
    }
}
