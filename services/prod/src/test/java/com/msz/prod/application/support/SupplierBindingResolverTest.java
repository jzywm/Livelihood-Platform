package com.msz.prod.application.support;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.prod.support.FakeSupplierBindingMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 4.1 验收：{@link SupplierBindingResolver} 是解析链唯一落点，只吃 {@code accountId}、
 * 只认 {@code status=ACTIVE} 的绑定，且对绑定表<b>只读</b>。
 *
 * <p>测试用 {@link FakeSupplierBindingMapper} 作 Mapper 替身（不连数据库），
 * 覆盖 {@code DISABLED} 视为未绑定与无行返回未绑定两类断言。</p>
 */
class SupplierBindingResolverTest {

    @Test
    @DisplayName("ACTIVE 绑定解析出 supplierId")
    void activeBindingResolvesToSupplierId() {
        FakeSupplierBindingMapper mapper = new FakeSupplierBindingMapper()
                .bind(100001L, "s_0001", SupplierBindingResolver.STATUS_ACTIVE);
        SupplierBindingResolver resolver = FakeSupplierBindingMapper.resolverFor(mapper);

        assertThat(resolver.resolve(100001L)).contains("s_0001");
    }

    @Test
    @DisplayName("DISABLED 视为未绑定（解绑置状态、不删行）")
    void disabledBindingIsTreatedAsUnbound() {
        FakeSupplierBindingMapper mapper = new FakeSupplierBindingMapper()
                .bind(100004L, "s_0003", "DISABLED");
        SupplierBindingResolver resolver = FakeSupplierBindingMapper.resolverFor(mapper);

        assertThat(resolver.resolve(100004L))
                .as("只有 ACTIVE 才算绑定；DISABLED 不得解析出供应商")
                .isEmpty();
    }

    @Test
    @DisplayName("查无该账户返回未绑定，不自动建行")
    void missingRowIsTreatedAsUnbound() {
        FakeSupplierBindingMapper mapper = new FakeSupplierBindingMapper();
        SupplierBindingResolver resolver = FakeSupplierBindingMapper.resolverFor(mapper);

        Optional<String> resolved = resolver.resolve(999_999L);

        assertThat(resolved).isEmpty();
        assertThat(mapper.rowCount()).as("解析是只读动作，不得为首个上架自动建绑定").isZero();
        assertThat(mapper.insertCalls()).isZero();
    }

    @Test
    @DisplayName("状态比较按 DDL 枚举字面量大小写敏感：active 不算 ACTIVE")
    void statusComparisonIsCaseSensitive() {
        FakeSupplierBindingMapper mapper = new FakeSupplierBindingMapper()
                .bind(100005L, "s_0001", "active");
        SupplierBindingResolver resolver = FakeSupplierBindingMapper.resolverFor(mapper);

        assertThat(resolver.resolve(100005L)).isEmpty();
    }

    @Test
    @DisplayName("解析与归属校验全程只读：不产生第二次绑定，也不写绑定行")
    void resolverNeverWritesBindings() {
        FakeSupplierBindingMapper mapper = new FakeSupplierBindingMapper()
                .bind(100001L, "s_0001", SupplierBindingResolver.STATUS_ACTIVE);
        SupplierBindingResolver resolver = FakeSupplierBindingMapper.resolverFor(mapper);

        assertThat(resolver.resolve(100001L)).contains("s_0001");
        assertThat(resolver.checkOwnership(100001L, "s_0001").allowed()).isTrue();
        resolver.checkOwnership(100001L, "s_0002");
        resolver.checkOwnership(999_999L, "s_0001");

        assertThat(mapper.insertCalls()).as("解析器不得调用 insert（绑定只由种子/运维写入）").isZero();
        assertThat(mapper.rowCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("Javadoc 写明解析链唯一落点 + 五处调用面 + 登记来源，且不碰 Web 类型")
    void javadocNamesSingleChainAndFiveCallSites() throws IOException {
        Path source = Path.of(
                "src/main/java/com/msz/prod/application/support/SupplierBindingResolver.java");
        assertThat(source).exists();
        String text = Files.readString(source, StandardCharsets.UTF_8);

        assertThat(text)
                .as("Javadoc 必须点名解析链唯一落点与五处调用面")
                .contains("解析链唯一落点", "五处", "种子/运维", "只由种子/运维登记写入");
        assertThat(text)
                .as("解析器不读 HTTP 头、不碰 Web 类型（Javadoc 只做说明，代码不得引入）")
                .doesNotContain("import jakarta.servlet", "import org.springframework.web",
                        "@RequestHeader(");
        assertThat(text)
                .as("解析器不得依赖 controller / infrastructure（G-05）")
                .doesNotContain("import com.msz.prod.controller", "import com.msz.prod.infrastructure");
        assertThat(text).as("解析器不写绑定行").doesNotContain(".insert(", ".update(");
    }
}