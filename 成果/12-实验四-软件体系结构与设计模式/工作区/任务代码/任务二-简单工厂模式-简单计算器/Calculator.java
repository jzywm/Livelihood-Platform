/**
 * 简单工厂类：根据运算符创建对应的运算对象。
 */
public class Calculator {
    public static Operation createOperation(char op) {
        Operation operation = null;
        switch (op) {
            case '+':
                operation = new AddOperation();
                break;
            case '-':
                operation = new SubOperation();
                break;
            case '*':
                operation = new MulOperation();
                break;
            case '/':
                operation = new DivOperation();
                break;
            default:
                throw new IllegalArgumentException("不支持的运算符：" + op);
        }
        return operation;
    }
}
