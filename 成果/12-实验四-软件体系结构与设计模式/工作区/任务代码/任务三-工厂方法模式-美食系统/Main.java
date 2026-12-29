/**
 * 客户端：分别通过 KFC 工厂和 MCD 工厂获取食物并烹饪。
 */
public class Main {
    public static void main(String[] args) {
        Food food_1 = new KFCFactory().createFood();
        food_1.cooking();
        Food food_2 = new MCDFactory().createFood();
        food_2.cooking();
    }
}
