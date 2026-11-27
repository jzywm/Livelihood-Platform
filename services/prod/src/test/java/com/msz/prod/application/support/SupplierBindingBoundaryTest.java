package com.msz.prod.application.support;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.prod.pojo.entity.SupplierBindingEntity;
import com.msz.prod.support.FakeSupplierBindingMapper;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 4.3 验收：归属边界与登记来源。
 *
 * <p>四类断言：</p>
 * <ol>
 *   <li><b>两条边界</b>：{@code supplier_binding} 查无请求的 {@code supplier_id} → 判定
 *       {@code 422 + 3005}；已入驻但归属不符 / 账号无绑定 / 绑定 DISABLED → {@code 403 + 2002}；</li>
 *   <li><b>不自动建行</b>：未登记账号校验后绑定行数不变、零写入；</li>
 *   <li><b>唯一键幂等</b>：同 {@code account_id} 重复登记返回 0 且不产生第二行（内存替身 + DDL 主键 +
 *       种子/ Mapper 的 {@code ON DUPLICATE KEY UPDATE} 三处证据）；</li>
 *   <li><b>登记来源</b>：绑定只由 Flyway 种子/运维脚本写入，契约无绑定类 operation、控制器不直连 Mapper。</li>
 * </ol>
 */
class SupplierBindingBoundaryTest {

    private static final FakeSupplierBindingMapper BINDINGS = seededBindings();

    private static FakeSupplierBindingMapper seededBindings() {
        return new FakeSupplierBindingMapper()
                .bind(100001L, "s_0001", SupplierBindingResolver.STATUS_ACTIVE)
                .bind(100002L, "s_0001", SupplierBindingResolver.STATUS_ACTIVE)
                .bind(100003L, "s_0002", SupplierBindingResolver.STATUS_ACTIVE)
                .bind(100004L, "s_0003", "DISABLED");
    }

    private final SupplierBindingResolver resolver = FakeSupplierBindingMapper.resolverFor(BINDINGS);

    @Test
    @DisplayName("请求的 supplierId 查无 → 422 + 3005（供应商未入驻）")
    void unregisteredSupplierIsUnprocessable() {
        SupplierOwnership ownership = resolver.checkOwnership(100001L, "s_9999");

        assertThat(ownership.verdict()).isEqualTo(SupplierOwnership.Verdict.SUPPLIER_NOT_REGISTERED);
        assertThat(ownership.allowed()).isFalse();
        assertThat(ownership.httpStatus()).isEqualTo(422);
        assertThat(ownership.errorCode()).isEqualTo(3005);
        assertThat(ownership.supplierId()).isNull();
    }

    @Test
    @DisplayName("已入驻但归属不符 → 403 + 2002（不泄露供应商属于谁）")
    void mismatchedOwnershipIsForbidden() {
        SupplierOwnership ownership = resolver.checkOwnership(100003L, "s_0001");

        assertThat(ownership.verdict()).isEqualTo(SupplierOwnership.Verdict.MISMATCH);
        assertThat(ownership.httpStatus()).isEqualTo(403);
        assertThat(ownership.errorCode()).isEqualTo(2002);
        assertThat(ownership.supplierId()).isNull();
    }

    @Test
    @DisplayName("账号无绑定 → 403 + 2002，且不自动建行")
    void unboundAccountIsForbiddenWithoutCreatingARow() {
        int rowsBefore = BINDINGS.rowCount();
        int insertsBefore = BINDINGS.insertCalls();

        SupplierOwnership ownership = resolver.checkOwnership(999_999L, "s_0002");

        assertThat(ownership.verdict()).isEqualTo(SupplierOwnership.Verdict.NOT_BOUND);
        assertThat(ownership.httpStatus()).isEqualTo(403);
        assertThat(ownership.errorCode()).isEqualTo(2002);
        assertThat(BINDINGS.rowCount()).as("未登记账号不得被自动建行").isEqualTo(rowsBefore);
        assertThat(BINDINGS.insertCalls()).as("校验只读，不写绑定").isEqualTo(insertsBefore);
    }

    @Test
    @DisplayName("绑定 DISABLED 视为未绑定 → 403 + 2002")
    void disabledBindingIsForbidden() {
        SupplierOwnership ownership = resolver.checkOwnership(100004L, "s_0003");

        assertThat(ownership.verdict()).isEqualTo(SupplierOwnership.Verdict.NOT_BOUND);
        assertThat(ownership.httpStatus()).isEqualTo(403);
        assertThat(ownership.errorCode()).isEqualTo(2002);
    }

    @Test
    @DisplayName("绑定一致才放行，且返回解析值供 item.supplier_id 写入")
    void matchingBindingIsAllowed() {
        SupplierOwnership ownership = resolver.checkOwnership(100001L, "s_0001");

        assertThat(ownership.verdict()).isEqualTo(SupplierOwnership.Verdict.BOUND);
        assertThat(ownership.allowed()).isTrue();
        assertThat(ownership.httpStatus()).isEqualTo(200);
        assertThat(ownership.errorCode()).isZero();
        assertThat(ownership.supplierId()).isEqualTo("s_0001");
    }

    @Test
    @DisplayName("同一 account_id 重复登记不产生第二行，也不改写既有绑定")
    void duplicateRegistrationDoesNotCreateSecondRow() {
        FakeSupplierBindingMapper mapper = new FakeSupplierBindingMapper();

        int first = mapper.insert(binding(100010L, "s_0001"));
        int second = mapper.insert(binding(100010L, "s_0002"));

        assertThat(first).as("首次登记 = 新增 1 行").isEqualTo(1);
        assertThat(second).as("重复登记被 account_id 主键幂等吸收").isZero();
        assertThat(mapper.rowCount()).isEqualTo(1);
        assertThat(mapper.duplicateInsertCalls()).isEqualTo(1);
        assertThat(mapper.supplierIdOf(100010L))
                .as("重复登记不改写历史绑定（种子可反复执行）")
                .isEqualTo("s_0001");
    }

    @Test
    @DisplayName("DDL 主键 + 种子/Mapper 幂等 SQL 三处证据：account_id 唯一")
    void schemaAndSeedEnforceOneRowPerAccount() throws IOException {
        String ddl = read("src/main/resources/db/migration/V1__prod_schema.sql");
        assertThat(ddl).contains("CREATE TABLE supplier_binding", "PRIMARY KEY (account_id)");

        String seed = read("src/main/resources/db/migration/V3__supplier_binding_seed.sql");
        assertThat(seed)
                .as("绑定行只由种子/运维登记，且可反复执行")
                .contains("INSERT INTO supplier_binding",
                        "ON DUPLICATE KEY UPDATE account_id = account_id");

        String mapper = read("src/main/java/com/msz/prod/repository/SupplierBindingMapper.java");
        assertThat(mapper)
                .as("登记 SQL 命中主键时 no-op，不产生第二行")
                .contains("ON DUPLICATE KEY UPDATE account_id = account_id");
    }

    @Test
    @DisplayName("契约无绑定类 operation，控制器不直连 SupplierBindingMapper")
    void noBindingOperationIsExposed() throws IOException {
        String openapi = read("docs/openapi.yaml");
        assertThat(Pattern.compile("(?m)^\\s{2}/[^\\n]*binding").matcher(openapi).find())
                .as("openapi 不得声明任何 binding 路径（绑定只由种子/运维脚本写入）")
                .isFalse();

        String controllers = readAllJavaUnder("src/main/java/com/msz/prod/controller");
        assertThat(controllers)
                .as("控制器不得绕过解析器直连绑定 Mapper")
                .doesNotContain("import com.msz.prod.repository.SupplierBindingMapper");
        assertThat(Pattern.compile("@(?:Get|Post|Put|Delete|Patch|Request)Mapping\\([^)]*binding")
                .matcher(controllers).find())
                .as("控制器不得提供绑定类写入口")
                .isFalse();
    }

    private static SupplierBindingEntity binding(long accountId, String supplierId) {
        SupplierBindingEntity entity = new SupplierBindingEntity();
        entity.setAccountId(accountId);
        entity.setSupplierId(supplierId);
        entity.setStatus(SupplierBindingResolver.STATUS_ACTIVE);
        return entity;
    }

    private static String read(String relativePath) throws IOException {
        Path path = Path.of(relativePath);
        assertThat(path).as("%s 必须存在", relativePath).exists();
        return Files.readString(path, StandardCharsets.UTF_8);
    }

    private static String readAllJavaUnder(String relativeDir) throws IOException {
        assertThat(Path.of(relativeDir)).as("%s 必须存在", relativeDir).exists();
        try (Stream<Path> paths = Files.walk(Path.of(relativeDir))) {
            return paths.filter(path -> path.toString().endsWith(".java"))
                    .map(SupplierBindingBoundaryTest::readUnchecked)
                    .collect(Collectors.joining("\n"));
        }
    }

    private static String readUnchecked(Path path) {
        try {
            return Files.readString(path, StandardCharsets.UTF_8);
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
    }
}