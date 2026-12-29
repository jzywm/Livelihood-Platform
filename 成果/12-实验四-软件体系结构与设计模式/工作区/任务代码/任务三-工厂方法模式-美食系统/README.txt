任务三：工厂方法模式——美食系统
==================================

一、文件说明
  FoodFactory.java   抽象工厂接口：Food createFood()
  KFCFactory.java    具体工厂：创建 KFC
  MCDFactory.java    具体工厂：创建 MCD（麦当劳）
  Food.java          抽象产品接口：void cooking()
  KFC.java           具体产品：cooking() 输出 KFC is cooking
  MCD.java           具体产品：cooking() 输出 MCD is cooking
  Main.java          客户端（主类）
  README.txt         本说明
  运行结果.txt       实测输出

二、编译运行（JDK 17）
  javac -encoding UTF-8 -d 编译产物 *.java
  java -Dfile.encoding=UTF-8 -cp 编译产物 Main

三、运行结果
  KFC is cooking
  MCD is cooking

四、设计说明
  1. 代码结构与类名、方法名、输出文字均按实验指导书示例代码（7 个文件）。
  2. 抽象工厂 FoodFactory 只声明工厂方法 createFood()；每个具体工厂只创建一个具体产品，
     新增产品时新增对应工厂即可，不必修改已有工厂与客户端，符合开闭原则。
  3. Main 中 new KFCFactory().createFood() 得到 KFC 食物，new MCDFactory().createFood()
     得到 MCD 食物，再分别调用 cooking()。
