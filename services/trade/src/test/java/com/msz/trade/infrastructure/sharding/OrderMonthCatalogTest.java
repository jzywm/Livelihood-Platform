package com.msz.trade.infrastructure.sharding;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.YearMonth;
import javax.sql.DataSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/**
 * 月表目录的单测（Ruling 2）：只查 {@code information_schema}、只认 {@code order_YYYYMM}、
 * 短缓存命中不再查库、查库失败不缓存空结果（否则会把「库不可用」伪装成「订单不存在」）。
 */
@DisplayName("Ruling 2：OrderMonthCatalog（information_schema + 短缓存）")
class OrderMonthCatalogTest {

    @Test
    @DisplayName("解析现有月表并按月份升序返回；非 yyyyMM 后缀跳过；30s 内二次调用走缓存")
    void listsMonthTablesAscendingAndCachesResult() throws SQLException {
        DataSource dataSource = mock(DataSource.class);
        Connection connection = mock(Connection.class);
        PreparedStatement statement = mock(PreparedStatement.class);
        ResultSet resultSet = mock(ResultSet.class);
        when(dataSource.getConnection()).thenReturn(connection);
        when(connection.getCatalog()).thenReturn("trade_it");
        when(connection.prepareStatement(anyString())).thenReturn(statement);
        when(statement.executeQuery()).thenReturn(resultSet);
        when(resultSet.next()).thenReturn(true, true, true, false);
        when(resultSet.getString(1)).thenReturn("order_202611", "order_bad", "order_202610");

        OrderMonthCatalog catalog = new OrderMonthCatalog(dataSource, 30_000L);

        assertThat(catalog.orderMonths()).containsExactly(YearMonth.of(2026, 10), YearMonth.of(2026, 11));
        assertThat(catalog.orderMonths()).as("缓存命中").hasSize(2);

        verify(dataSource, times(1)).getConnection();
        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(connection, times(1)).prepareStatement(sql.capture());
        assertThat(sql.getValue()).contains("information_schema.tables")
                .contains("REGEXP '^order_[0-9]{6}$'");
        verify(statement).setString(1, "trade_it");
    }

    @Test
    @DisplayName("缓存过期后重新查库（月表按月新增，≤60s 内可见）")
    void cacheExpiresAndReloads() throws Exception {
        DataSource dataSource = mock(DataSource.class);
        Connection connection = mock(Connection.class);
        PreparedStatement statement = mock(PreparedStatement.class);
        ResultSet resultSet = mock(ResultSet.class);
        when(dataSource.getConnection()).thenReturn(connection);
        when(connection.getCatalog()).thenReturn("trade_it");
        when(connection.prepareStatement(anyString())).thenReturn(statement);
        when(statement.executeQuery()).thenReturn(resultSet);
        when(resultSet.next()).thenReturn(true, false, true, false);
        when(resultSet.getString(1)).thenReturn("order_202611");

        OrderMonthCatalog catalog = new OrderMonthCatalog(dataSource, 1L);
        assertThat(catalog.orderMonths()).hasSize(1);
        Thread.sleep(5L);
        assertThat(catalog.orderMonths()).hasSize(1);
        verify(dataSource, times(2)).getConnection();
    }

    @Test
    @DisplayName("查库失败抛异常且不缓存空结果（不得把库故障伪装成订单不存在）")
    void databaseFailureIsPropagatedAndNotCached() throws SQLException {
        DataSource dataSource = mock(DataSource.class);
        when(dataSource.getConnection()).thenThrow(new SQLException("connection refused"));

        OrderMonthCatalog catalog = new OrderMonthCatalog(dataSource, 30_000L);

        assertThatThrownBy(catalog::orderMonths).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(catalog::orderMonths).isInstanceOf(IllegalStateException.class);
    }
}