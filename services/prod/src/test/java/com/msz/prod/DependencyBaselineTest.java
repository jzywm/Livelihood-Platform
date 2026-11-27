package com.msz.prod;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/**
 * 依赖基线：design D1 的装配结果必须真的在测试 classpath 上。
 *
 * <p>断言对象是依赖坐标的实际落点，而不是 pom 文本：MyBatis（{@code org.mybatis:mybatis}）、
 * Flyway、Lettuce 与平台公共库 {@code com.msz:common}。缺任一依赖本测试即红。</p>
 */
class DependencyBaselineTest {

    @Test
    void persistenceCacheAndCommonLibrariesAreOnClasspath() {
        assertThat(packageOf("org.apache.ibatis.session.SqlSessionFactory")).startsWith("org.apache.ibatis");
        assertThat(packageOf("org.flywaydb.core.Flyway")).startsWith("org.flywaydb");
        assertThat(packageOf("io.lettuce.core.RedisClient")).startsWith("io.lettuce");
        assertThat(packageOf("com.msz.common.api.Envelope")).startsWith("com.msz.common");
    }

    @Test
    void mybatisComesFromThePlatformManagedArtifact() {
        String codeSource = new java.io.File(
                org.apache.ibatis.session.SqlSessionFactory.class.getProtectionDomain()
                        .getCodeSource().getLocation().getPath()).getName();

        assertThat(codeSource).contains("mybatis");
    }

    private static String packageOf(String className) {
        try {
            return Class.forName(className).getPackageName();
        } catch (ClassNotFoundException e) {
            throw new AssertionError("classpath 缺少依赖：" + className, e);
        }
    }
}