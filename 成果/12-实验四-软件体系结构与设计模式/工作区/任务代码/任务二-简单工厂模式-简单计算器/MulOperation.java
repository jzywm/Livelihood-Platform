/**
 * 乘法运算。
 */
public class MulOperation extends Operation {
    @Override
    public int getResult() {
        return getNumberA() * getNumberB();
    }
}
