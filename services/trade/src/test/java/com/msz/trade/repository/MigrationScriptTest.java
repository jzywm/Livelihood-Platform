package com.msz.trade.repository;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * G5 验收：V5 迁移脚本（{@code delivery_order_id}）此前<b>零直接测试</b>，本类补纯文本静态断言，
 * 不连数据库（仿 {@code services/prod/src/test/java/.../MigrationScriptTest.java} 的写法）。
 *
 * <p><b>被测对象</b>：{@code classpath:db/migration/V5__trade_order_delivery_order_id.sql}
 * （随产物发布的那一份，不是源码目录里的另一份）。</p>
 *
 * <h2>断言口径（design D4 / tasks 3.2）</h2>
 * <ol>
 *   <li>脚本对表结构<b>只</b>做 {@code ALTER TABLE ... ADD COLUMN}：一条 ADD COLUMN、
 *       无 CREATE/ALTER 其它形态、不改既有列（无 MODIFY / CHANGE / DROP / RENAME COLUMN）；</li>
 *   <li>列定义可空且与 D4 一致：{@code delivery_order_id VARCHAR(64) NULL}
 *       （{@code NULL DEFAULT NULL} 是同义的可空写法），<b>不</b>是 {@code NOT NULL}；</li>
 *   <li>先加列、<b>不回填</b>：脚本不含 {@code UPDATE} / {@code INSERT}，也不给列设任何非 NULL
 *       默认值（{@code DEFAULT NULL} 只是「未建单为 NULL」的显式写法，不是回填）；</li>
 *   <li>只补月表：目标表由 {@code information_schema} 按 {@code ^order_[0-9]{6}$} 动态枚举，
 *       DDL 里不硬编码某一月表（否则新月份仍会漏列）。</li>
 * </ol>
 *
 * <p><b>为什么先剥注释</b>：脚本的回滚说明里写了
 * {@code ALTER TABLE ... DROP COLUMN delivery_order_id}，那是注释而非可执行语句；
 * 不剥注释会把这些词当成真的破坏性 DDL（断言必须只看可执行部分）。</p>
 */
@DisplayName("G5：V5 迁移静态断言（只 ADD COLUMN、VARCHAR(64) NULL、无 UPDATE/INSERT/NOT NULL/DEFAULT 回填、不改既有列）")
class MigrationScriptTest {

    private static final String V5_FILE = "V5__trade_order_delivery_order_id.sql";

    /** 列定义：{@code VARCHAR(64) NULL}，允许同义写法 {@code NULL DEFAULT NULL}。 */
    private static final Pattern COLUMN_DEFINITION = Pattern.compile(
            "ADD COLUMN DELIVERY_ORDER_ID VARCHAR\\(64\\) NULL(?: DEFAULT NULL)?");

    /** 硬编码月表（{@code order_202611}）——本脚本必须动态枚举，不得写死某个月。 */
    private static final Pattern HARDCODED_MONTH_TABLE = Pattern.compile(
            "ALTER TABLE `?ORDER_\\d{6}");

    /** V5 可执行部分（已剥注释）的归一化文本：大写 + 空白折叠。 */
    private static String normalized;

    @BeforeAll
    static void loadAndNormalize() throws IOException, URISyntaxException {
        Path dir = Path.of(Objects.requireNonNull(
                MigrationScriptTest.class.getClassLoader().getResource("db/migration"),
                "classpath:db/migration 不存在：迁移脚本未随资源发布").toURI());
        Path v5 = dir.resolve(V5_FILE);
        assertThat(Files.exists(v5)).as("V5 迁移必须随产物发布：%s", v5).isTrue();
        normalized = stripComments(Files.readString(v5, StandardCharsets.UTF_8))
                .toUpperCase(Locale.ROOT)
                .replaceAll("\\s+", " ");
    }

    @Test
    @DisplayName("G5 V5 只加一列 delivery_order_id：VARCHAR(64) NULL、可空、不改既有列")
    void deliveryOrderIdColumnIsAddedNullableOnly() {
        assertThat(normalized).as("必须是对月表的 ALTER TABLE ADD COLUMN")
                .contains("ALTER TABLE", "ADD COLUMN DELIVERY_ORDER_ID VARCHAR(64) NULL");

        Matcher definition = COLUMN_DEFINITION.matcher(normalized);
        assertThat(definition.find())
                .as("列类型必须是 VARCHAR(64) NULL（或等价可空写法 NULL DEFAULT NULL），实际：%s", normalized)
                .isTrue();

        assertThat(countOf(normalized, "ADD COLUMN")).as("只加这一列（不夹带别的列）").isEqualTo(1);

        assertThat(normalized)
                .as("可空：MUST NOT 出现 NOT NULL（历史订单与新订单都可能为 NULL，D4 / P-61）")
                .doesNotContain("NOT NULL");
        assertThat(normalized)
                .as("只加列、不改既有列：无 MODIFY / CHANGE / DROP / RENAME / ALTER COLUMN")
                .doesNotContain("MODIFY COLUMN", "CHANGE COLUMN", "ALTER COLUMN",
                        "DROP COLUMN", "RENAME COLUMN");
        assertThat(normalized)
                .as("不新增表 / 索引 / 约束（本迁移只补一列）")
                .doesNotContain("CREATE TABLE", "DROP TABLE", "CREATE INDEX", "DROP INDEX",
                        "ADD INDEX", "ADD KEY", "ADD CONSTRAINT", "PRIMARY KEY", "UNIQUE KEY");
    }

    @Test
    @DisplayName("G5 先加列不回填：无 UPDATE / INSERT / 非 NULL DEFAULT，只动态补月表")
    void noBackfillAndOnlyMonthlyTablesAreTouched() {
        assertThat(normalized)
                .as("DML 一律禁止：先加列、不回填，未建单的订单保持 NULL（不写占位值、不拿交易单号兜底）")
                .doesNotContain("UPDATE", "INSERT");

        assertThat(normalized)
                .as("不给列设非 NULL 默认值（DEFAULT NULL 只是可空写法的显式表达，不算回填）")
                .doesNotContain("DEFAULT '", "DEFAULT 0,", "DEFAULT 0)");

        assertThat(normalized)
                .as("目标表由 information_schema 按 ^order_[0-9]{6}$ 动态枚举")
                .contains("INFORMATION_SCHEMA.TABLES", "INFORMATION_SCHEMA.COLUMNS",
                        "REGEXP '^ORDER_[0-9]{6}$'");
        assertThat(HARDCODED_MONTH_TABLE.matcher(normalized).find())
                .as("DDL 不得硬编码某一月表（否则新月份仍会漏列）")
                .isFalse();
        assertThat(normalized)
                .as("不写死任何具体月表名")
                .doesNotContain("ORDER_2026", "ORDER_2025");
    }

    // ── 解析工具 ───────────────────────────────────────────────────────────

    /** 只保留可执行 SQL：剥掉 {@code /* *}{@code /} 块注释与 {@code --} 行注释。 */
    private static String stripComments(String sql) {
        return sql.replaceAll("(?s)/\\*.*?\\*/", " ")
                .replaceAll("--[^\\n]*", " ");
    }

    /** 子串出现次数（断言「只加一列」用）。 */
    private static int countOf(String text, String needle) {
        int count = 0;
        int index = text.indexOf(needle);
        while (index >= 0) {
            count++;
            index = text.indexOf(needle, index + needle.length());
        }
        return count;
    }
}