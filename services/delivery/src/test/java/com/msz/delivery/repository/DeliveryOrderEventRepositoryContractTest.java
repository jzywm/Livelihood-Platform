package com.msz.delivery.repository;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Update;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 任务 3.3 的接口契约验收（<b>不需要真库，{@code mvn test} 恒跑</b>）：
 * 事件仓储与事件 Mapper 只提供追加/读取，<b>没有任何更新或删除语义的入口</b>。
 *
 * <p>「只增不改」是 P-02 / er.md §7.2 的硬约束。除了行为用例（两次追加后行数为 2，见
 * {@link DeliveryDataMysqlTest}），这条用例从<b>方法集</b>上封死：有人日后往仓储里加
 * {@code updateXxx}/{@code deleteXxx}/{@code save}/{@code upsert}，这里立刻红——
 * 因为「能改」的能力一旦存在，治理审计就不再可复核。</p>
 */
class DeliveryOrderEventRepositoryContractTest {

    /** 会改写/删除既有行的命名（大小写不敏感；{@code save} 含 save-or-update 语义）。 */
    private static final Pattern MUTATING_NAME = Pattern.compile(
            "^(update|delete|remove|save|upsert|modify|merge|overwrite|patch|put|replace|change).*",
            Pattern.CASE_INSENSITIVE);

    /** 只增不改允许的方法名前缀：追加 + 读取（新增读方法不应让本用例误红）。 */
    private static final Pattern READ_OR_APPEND_NAME = Pattern.compile(
            "^(append|insert|list|select|find|count).*", Pattern.CASE_INSENSITIVE);

    @Test
    @DisplayName("3.3 事件仓储只增不改：公开方法只有 append / listByOrderId / countByOrderId，"
            + "无 update/delete/save-or-update 语义")
    void repositoryExposesOnlyAppendAndRead() {
        Set<String> methodNames = Arrays.stream(DeliveryOrderEventRepository.class.getDeclaredMethods())
                .filter(method -> !method.isSynthetic())
                .map(Method::getName)
                .collect(Collectors.toSet());

        assertThat(methodNames)
                .as("事件仓储必须提供 append（只增）")
                .contains("append");
        assertThat(methodNames)
                .as("每个方法只能是追加或读取（append/insert/list/select/find/count 前缀）")
                .allMatch(name -> READ_OR_APPEND_NAME.matcher(name).matches());
        assertThat(methodNames)
                .as("不得出现任何更新/删除语义的方法名")
                .noneMatch(name -> MUTATING_NAME.matcher(name).matches());
    }

    @Test
    @DisplayName("3.3 事件 Mapper 只增不改：只有 INSERT 与 SELECT，无 @Update/@Delete 注解、无更新语义方法名")
    void eventMapperHasNoUpdateOrDelete() {
        List<Method> methods = List.of(DeliveryOrderEventMapper.class.getDeclaredMethods());

        assertThat(methods).isNotEmpty();
        for (Method method : methods) {
            assertThat(method.getAnnotation(Update.class))
                    .as("%s 不得标 @Update（只增不改）", method.getName()).isNull();
            assertThat(method.getAnnotation(Delete.class))
                    .as("%s 不得标 @Delete（只增不改）", method.getName()).isNull();
            assertThat(method.getName())
                    .as("%s 不得是更新/删除语义的方法名", method.getName())
                    .doesNotMatch(MUTATING_NAME);
        }
        Set<String> mapperMethodNames = methods.stream().map(Method::getName).collect(Collectors.toSet());
        assertThat(mapperMethodNames).as("事件 Mapper 必须有 insert（只增）").contains("insert");
        assertThat(mapperMethodNames)
                .as("事件 Mapper 的方法只能是插入或查询")
                .allMatch(name -> READ_OR_APPEND_NAME.matcher(name).matches());
    }

    @Test
    @DisplayName("3.3 类注释写明「只增不改（append-only）」")
    void classJavadocStatesAppendOnly() throws IOException {
        Path source = Path.of("src/main/java/com/msz/delivery/repository/DeliveryOrderEventRepository.java");
        assertThat(source).as("仓储源码在模块工作目录下可读").exists();

        String text = Files.readString(source, StandardCharsets.UTF_8);
        assertThat(text).contains("只增不改").contains("append-only");
    }
}