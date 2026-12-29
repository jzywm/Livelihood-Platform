/**
 * 客户端：用简单工厂创建四种运算对象，分别验证 20 与 10 的四则运算。
 */
public class Test {
    public static void main(String[] args) {
        // 加法：20 + 10 = 30
        Operation op1 = Calculator.createOperation('+');
        op1.setNumberA(20);
        op1.setNumberB(10);
        int result = op1.getResult();
        System.out.println(result);

        // 减法：20 - 10 = 10
        Operation op2 = Calculator.createOperation('-');
        op2.setNumberA(20);
        op2.setNumberB(10);
        System.out.println(op2.getResult());

        // 乘法：20 * 10 = 200
        Operation op3 = Calculator.createOperation('*');
        op3.setNumberA(20);
        op3.setNumberB(10);
        System.out.println(op3.getResult());

        // 除法：20 / 10 = 2
        Operation op4 = Calculator.createOperation('/');
        op4.setNumberA(20);
        op4.setNumberB(10);
        System.out.println(op4.getResult());
    }
}
