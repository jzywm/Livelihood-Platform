/**
 * 除法运算。整数除法，除数为 0 时抛出算术异常。
 */
public class DivOperation extends Operation {
    @Override
    public int getResult() {
        if (getNumberB() == 0) {
            throw new ArithmeticException("除数不能为 0");
        }
        return getNumberA() / getNumberB();
    }
}
