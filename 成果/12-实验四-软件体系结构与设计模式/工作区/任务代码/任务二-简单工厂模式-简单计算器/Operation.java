/**
 * 运算抽象类：封装两个操作数，并定义统一的运算接口。
 */
public abstract class Operation {
    private int numberA;
    private int numberB;

    public int getNumberA() {
        return numberA;
    }

    public void setNumberA(int numberA) {
        this.numberA = numberA;
    }

    public int getNumberB() {
        return numberB;
    }

    public void setNumberB(int numberB) {
        this.numberB = numberB;
    }

    /**
     * 执行运算并返回结果，由具体运算类实现。
     */
    public abstract int getResult();
}
