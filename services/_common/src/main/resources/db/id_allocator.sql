-- 公共层号段兜底表：雪花轨时钟回拨超预算时切号段轨取号（L2），被 gateway / acc / civic 共用。
-- 表名不带服务前缀：这是公共层资产而非某个业务服务的私有表（它落共享主库）。
-- 排序规则：MySQL 8.0.35 生产口径为 utf8mb4_0900_ai_ci（8.0 起 utf8mb4 的默认排序规则），
--   故本表只声明字符集、随服务器默认落地；此处不写字面量 COLLATE，因为 _common 的单测要用
--   mariaDB4j（捆绑 MariaDB 10.2.11）真实执行本文件，该版本不识别 0900 排序规则（ERROR 1273），
--   写了字面量就会让「本文件可被真实执行」这条取证变成不可能。
CREATE TABLE IF NOT EXISTS id_allocator (
  biz_tag    VARCHAR(64)  NOT NULL COMMENT '业务标签：号段轨按 bizTag 隔离，一行一个标签',
  max_id     BIGINT       NOT NULL DEFAULT 0 COMMENT '已分配的最大号（区间右端），只增不减',
  step       INT          NOT NULL DEFAULT 1000 COMMENT '步长：一次领取的号段长度',
  holder     VARCHAR(128) NULL COMMENT '租约持有者标识（实例 id）',
  expire_at  DATETIME(3)  NULL COMMENT '租约到期时间，取数据库时钟',
  updated_at DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  PRIMARY KEY (biz_tag)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='号段领取表：条件更新按主键 biz_tag 定位单行，主键即并发更新的行锁键';
