任务二：简单工厂模式——简单计算器
====================================

一、文件说明
  Operation.java      运算抽象类：numberA、numberB 及 getter/setter，抽象 getResult()
  AddOperation.java   加法运算（numberA + numberB）
  SubOperation.java   减法运算（numberA - numberB）
  MulOperation.java   乘法运算（numberA * numberB）
  DivOperation.java   除法运算（numberA / numberB，整数除法；除数为 0 抛 ArithmeticException）
  Calculator.java     简单工厂类：static Operation createOperation(char op)
  Test.java           客户端（主类）：用工厂创建四种运算并输出结果
  README.txt          本说明
  运行结果.txt        实测输出

二、编译运行（JDK 17）
  javac -encoding UTF-8 -d 编译产物 *.java
  java -Dfile.encoding=UTF-8 -cp 编译产物 Test

三、运行结果
  30
  10
  200
  2
  依次为 20+10、20-10、20*10、20/10 的结果（操作数均为 20 与 10）。

四、设计说明
  1. 参照实验指导书示例代码：Test 中用 Calculator.createOperation('+') 创建运算对象，
     setNumberA(20)、setNumberB(10)，getResult() 取结果并 println；按任务要求把四种运算各验一遍。
  2. Operation 的运算数类型为 int，与指导书 Test 中「int result」的写法一致；
     除法为整数除法，20 / 10 = 2。
  3. 工厂方法对未知运算符抛出 IllegalArgumentException，避免返回 null。
  4. 除数为 0 时 DivOperation 抛出 ArithmeticException("除数不能为 0")。
