/**
 * 加法运算。
 */
public class AddOperation extends Operation {
    @Override
    public int getResult() {
        return getNumberA() + getNumberB();
    }
}
