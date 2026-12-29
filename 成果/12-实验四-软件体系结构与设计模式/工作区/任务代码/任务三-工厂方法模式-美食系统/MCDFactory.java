/**
 * 具体工厂：负责创建 MCD（麦当劳）食物。
 */
public class MCDFactory implements FoodFactory {
    @Override
    public Food createFood() {
        return new MCD();
    }
}
