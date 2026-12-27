
/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;
DROP TABLE IF EXISTS `perf_run`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `perf_run` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `run_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '压测轮次唯一标识（幂等键）',
  `scenario_name` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '场景名',
  `started_at` datetime(3) NOT NULL COMMENT '开始时间（UTC）',
  `ended_at` datetime(3) DEFAULT NULL COMMENT '结束时间（UTC）',
  `concurrency` int NOT NULL COMMENT '并发数',
  `duration_seconds` int NOT NULL COMMENT '持续时长（秒）',
  `target_env` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '目标环境',
  `conclusion` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '结论',
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_perf_run_run_id` (`run_id`)
) ENGINE=InnoDB AUTO_INCREMENT=6 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='压测轮次';
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `perf_run` WRITE;
/*!40000 ALTER TABLE `perf_run` DISABLE KEYS */;
INSERT INTO `perf_run` VALUES (3,'prd34-task5-compare-20261217','PRD34-tasks5-compare-local-stub','2026-12-17 13:12:30.501','2026-12-17 13:12:44.306',2,14,'local','LOCAL_VERIFY_ONLY','2026-12-17 13:14:04.757','2026-12-17 13:14:04.757'),(1,'prd34-task5-verify-20261217','PRD34-tasks5-verify-local-stub','2026-12-17 13:04:53.822','2026-12-17 13:06:05.922',2,73,'local','LOCAL_VERIFY_ONLY','2026-12-17 13:10:10.429','2026-12-17 13:10:10.429');
/*!40000 ALTER TABLE `perf_run` ENABLE KEYS */;
UNLOCK TABLES;
DROP TABLE IF EXISTS `perf_metric`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `perf_metric` (
  `id` bigint NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `run_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '轮次外键，指向 perf_run.run_id',
  `label` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '事务/接口名',
  `bucket_start` datetime(3) NOT NULL COMMENT '分钟桶起点（UTC，整分钟对齐）',
  `sample_count` bigint NOT NULL COMMENT '样本数',
  `avg_ms` decimal(14,3) NOT NULL COMMENT '平均响应时间（毫秒）',
  `p50_ms` decimal(14,3) NOT NULL COMMENT 'P50（毫秒）',
  `p90_ms` decimal(14,3) NOT NULL COMMENT 'P90（毫秒）',
  `p95_ms` decimal(14,3) NOT NULL COMMENT 'P95（毫秒）',
  `p99_ms` decimal(14,3) NOT NULL COMMENT 'P99（毫秒）',
  `min_ms` decimal(14,3) NOT NULL COMMENT '最小响应时间（毫秒）',
  `max_ms` decimal(14,3) NOT NULL COMMENT '最大响应时间（毫秒）',
  `error_count` bigint NOT NULL COMMENT '错误数（不含 429，429 单列口径见 perf 报告）',
  `error_rate` decimal(8,4) NOT NULL COMMENT '错误率（百分比，0-100）',
  `tps` decimal(14,3) NOT NULL COMMENT '吞吐量（样本数/秒）',
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_perf_metric_run_label_bucket` (`run_id`,`label`,`bucket_start`),
  KEY `idx_perf_metric_run_bucket` (`run_id`,`bucket_start`),
  CONSTRAINT `fk_perf_metric_run` FOREIGN KEY (`run_id`) REFERENCES `perf_run` (`run_id`)
) ENGINE=InnoDB AUTO_INCREMENT=30 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='压测采样点（label × 1分钟聚合）';
/*!40101 SET character_set_client = @saved_cs_client */;

LOCK TABLES `perf_metric` WRITE;
/*!40000 ALTER TABLE `perf_metric` DISABLE KEYS */;
INSERT INTO `perf_metric` VALUES (1,'prd34-task5-verify-20261217','TASK5-01-home','2026-12-17 13:04:00.000',12,22.500,8.000,98.000,98.000,98.000,6.000,98.000,0,0.0000,2.268,'2026-12-17 13:10:10.434','2026-12-17 13:10:10.434'),(2,'prd34-task5-verify-20261217','TASK5-01-home','2026-12-17 13:05:00.000',116,6.690,6.000,8.000,9.000,10.000,5.000,13.000,0,0.0000,1.965,'2026-12-17 13:10:10.434','2026-12-17 13:10:10.434'),(3,'prd34-task5-verify-20261217','TASK5-01-home','2026-12-17 13:06:00.000',12,6.000,6.000,7.000,7.000,7.000,5.000,7.000,0,0.0000,2.306,'2026-12-17 13:10:10.434','2026-12-17 13:10:10.434'),(4,'prd34-task5-verify-20261217','TASK5-02-ping','2026-12-17 13:04:00.000',12,8.000,8.000,9.000,11.000,11.000,6.000,11.000,0,0.0000,2.309,'2026-12-17 13:10:10.434','2026-12-17 13:10:10.434'),(5,'prd34-task5-verify-20261217','TASK5-02-ping','2026-12-17 13:05:00.000',116,7.095,7.000,8.000,9.000,16.000,5.000,44.000,0,0.0000,1.965,'2026-12-17 13:10:10.434','2026-12-17 13:10:10.434'),(6,'prd34-task5-verify-20261217','TASK5-02-ping','2026-12-17 13:06:00.000',12,6.167,6.000,7.000,8.000,8.000,5.000,8.000,0,0.0000,2.306,'2026-12-17 13:10:10.434','2026-12-17 13:10:10.434'),(13,'prd34-task5-compare-20261217','SMOKE-01-canary','2026-12-17 13:12:00.000',50,6.580,6.000,8.000,10.000,15.000,5.000,15.000,0,0.0000,3.767,'2026-12-17 13:14:04.763','2026-12-17 13:14:04.763'),(14,'prd34-task5-compare-20261217','TASK5-01-home','2026-12-17 13:12:00.000',50,9.760,6.000,7.000,13.000,88.000,5.000,88.000,0,0.0000,3.741,'2026-12-17 13:14:04.763','2026-12-17 13:14:04.763'),(15,'prd34-task5-compare-20261217','TASK5-02-ping','2026-12-17 13:12:00.000',50,6.280,6.000,7.000,8.000,9.000,5.000,9.000,0,0.0000,3.766,'2026-12-17 13:14:04.763','2026-12-17 13:14:04.763'),(16,'prd34-task5-compare-20261217','TASK5-03-throttled-429','2026-12-17 13:12:00.000',50,4.100,4.000,5.000,10.000,13.000,3.000,13.000,0,0.0000,3.766,'2026-12-17 13:14:04.763','2026-12-17 13:14:04.763'),(17,'prd34-task5-compare-20261217','TASK5-04-error-500','2026-12-17 13:12:00.000',50,3.660,3.000,5.000,5.000,9.000,3.000,9.000,50,100.0000,3.771,'2026-12-17 13:14:04.763','2026-12-17 13:14:04.763');
/*!40000 ALTER TABLE `perf_metric` ENABLE KEYS */;
UNLOCK TABLES;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

