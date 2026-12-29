任务四：策略模式——电影院售票系统
====================================

一、文件说明
  Discount.java          折扣策略接口：void calculate(double price)
  StudentDiscount.java   学生折扣：8 折（price * 0.8）
  ChildrenDiscount.java  儿童折扣：减免 10 元（price - 10）
  VIPDiscount.java       VIP 折扣：先输出「增加积分！」，再半价（price * 0.5）
  MovieTicket.java       电影票（上下文）：price、discount、setPrice、getPrice、setDiscount
  Client.java            客户端（主类）：演示学生票与 VIP 票
  README.txt             本说明
  运行结果.txt           实测输出

二、编译运行（JDK 17）
  javac -encoding UTF-8 -d 编译产物 *.java
  java -Dfile.encoding=UTF-8 -cp 编译产物 Client

三、运行结果
  折后价为：40.0
  ----------------
  增加积分！
  折后价为：25.0

四、设计说明
  1. 依据实验指导书类图：MovieTicket 有 price:double、setPrice(double)、getPrice():double、
     setDiscount(Discount)；Discount 的 calculate(double price):void 由三个具体策略实现。
     类图上的「setDicount」为拼写笔误，代码中按正确拼写使用 setDiscount。
  2. 类图规定 calculate 返回 void，因此各具体策略在 calculate 内直接输出「折后价为：…」
     （VIP 先输出「增加积分！」再输出折后价）；MovieTicket.getPrice() 触发策略计算。
  3. Client 演示两段：50 元学生票 8 折 → 折后价为：40.0；50 元 VIP 票半价 →
     增加积分！/ 折后价为：25.0。中间的分隔线「----------------」为自定的输出格式，
     对应指导书运行截图中两段结果之间的分隔。
  4. ChildrenDiscount 已按类图实现（原价 50 元时输出 折后价为：40.0），
     为与指导书运行截图的两段输出保持一致，Client 未演示儿童票。
