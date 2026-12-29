/**
 * 具体工厂：负责创建 KFC 食物。
 */
public class KFCFactory implements FoodFactory {
    @Override
    public Food createFood() {
        return new KFC();
    }
}
