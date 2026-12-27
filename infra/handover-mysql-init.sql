-- 交付演示编排的数据库初始化（仅在 MySQL 数据卷为空时由 docker-entrypoint-initdb.d 执行一次）。
-- 库名按「库-per-服务」现状：acc / cred / perf / prod / trade / profile / delivery / aicore。
-- 账号由编排传入的 root 使用（仅限本地演示编排；正式环境必须改用最小权限账号）。
CREATE DATABASE IF NOT EXISTS `acc` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS `cred` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS `perf` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS `prod` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS `trade` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS `profile` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS `delivery` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS `aicore` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
