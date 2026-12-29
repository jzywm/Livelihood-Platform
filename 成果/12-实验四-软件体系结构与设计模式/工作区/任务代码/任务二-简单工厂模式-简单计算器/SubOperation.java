/**
 * 减法运算。
 */
public class SubOperation extends Operation {
    @Override
    public int getResult() {
        return getNumberA() - getNumberB();
    }
}
