package com.msz.acc.repository;

import org.apache.ibatis.builder.StaticSqlSource;
import org.apache.ibatis.executor.Executor;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.mapping.SqlCommandType;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.ResultHandler;
import org.apache.ibatis.session.RowBounds;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class TableNameGuardInterceptorTest {

    private final TableNameGuardInterceptor interceptor = new TableNameGuardInterceptor();

    private static Invocation invocation(String statementId, Object parameter, Executor executor) throws Exception {
        Configuration configuration = new Configuration();
        MappedStatement statement = new MappedStatement.Builder(configuration, statementId,
                new StaticSqlSource(configuration, "SELECT 1"), SqlCommandType.SELECT).build();
        Method query = Executor.class.getMethod("query", MappedStatement.class, Object.class,
                RowBounds.class, ResultHandler.class);
        return new Invocation(executor, query,
                new Object[]{statement, parameter, RowBounds.DEFAULT, null});
    }

    private Object intercept(String statementId, Object parameter) throws Throwable {
        Executor executor = mock(Executor.class);
        Object result = interceptor.intercept(invocation(statementId, parameter, executor));
        verify(executor).query(org.mockito.ArgumentMatchers.any(MappedStatement.class),
                org.mockito.ArgumentMatchers.eq(parameter), org.mockito.ArgumentMatchers.any(RowBounds.class),
                org.mockito.ArgumentMatchers.any());
        return result;
    }

    @Test
    @DisplayName("批量查询：合法月表列表逐项校验后放行")
    void batchTablesValidPasses() throws Throwable {
        Map<String, Object> params = new HashMap<>();
        params.put("tables", List.of("wallet_flow_202501", "wallet_flow_202502"));
        intercept("com.msz.acc.repository.WalletFlowMapper.selectByAccountAndRangeTables", params);
    }

    @Test
    @DisplayName("批量查询：列表中含非法表名即拒绝且不执行 SQL")
    void batchTablesInvalidRejected() throws Throwable {
        assertThatThrownBy(() -> intercept(
                "com.msz.acc.repository.WalletFlowMapper.aggregateByAccountAndRangeTables",
                Map.of("tables", List.of("wallet_flow_202501", "wallet_flow_202501; DROP TABLE x"))))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("批量查询：tables 缺失、空列表或含非字符串项均拒绝")
    void batchTablesMissingOrMalformedRejected() {
        for (String id : List.of("WalletFlowMapper.countByAccountAndRangeTables",
                "WalletFlowMapper.selectByAccountAndRangeTables",
                "WalletFlowMapper.aggregateByAccountAndRangeTables")) {
            assertThatThrownBy(() -> intercept(id, Map.of()))
                    .isInstanceOf(IllegalArgumentException.class);
            assertThatThrownBy(() -> intercept(id, Map.of("tables", List.of())))
                    .isInstanceOf(IllegalArgumentException.class);
            assertThatThrownBy(() -> intercept(id, Map.of("tables", Arrays.asList("wallet_flow_202501", 1))))
                    .isInstanceOf(IllegalArgumentException.class);
        }
    }

    @Test
    @DisplayName("旧单表查询：非法/缺失 tableName 拒绝，合法放行")
    void singleTableGuardStillWorks() {
        assertThatThrownBy(() -> intercept("WalletFlowMapper.selectByAccountAndRange",
                Map.of("tableName", "wallet_flow_2025; DROP TABLE x")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> intercept("WalletFlowMapper.selectAllByRange", Map.of()))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("非受保护语句直接放行")
    void unrelatedStatementPasses() throws Throwable {
        Executor executor = mock(Executor.class);
        interceptor.intercept(invocation("WalletFlowMapper.insert", Map.of("tableName", "bad"), executor));
        verify(executor).query(org.mockito.ArgumentMatchers.any(MappedStatement.class),
                org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any(RowBounds.class),
                org.mockito.ArgumentMatchers.any());
    }
}
