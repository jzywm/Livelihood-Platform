package com.msz.trade.controller;

import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.msz.common.api.ErrorCode;
import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.trade.config.TradeShardingConfiguration;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.TradeDaoSupport;
import javax.sql.DataSource;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 任务 2.2 验收第 3 条的 HTTP 层断言：缺 {@code created_at} → <b>{@code 400 + 1003}</b>，且请求
 * 不可能写库（{@code /trade/orders} 业务 controller 属后续组，本类按父 agent Ruling 3 用
 * <b>测试专用 controller</b> + {@code @WebMvcTest} 局部装配）。
 *
 * <p>装配链路是生产的：测试 controller → 生产 {@link OrderDao}（真实 MyBatis 工厂 + 两个真实
 * 月表拦截器，见 {@link TradeShardingConfiguration}）→ 生产 {@link GlobalExceptionHandler}。
 * 唯一替身是数据源：指向不可达的 {@code 127.0.0.1:1}，因此<b>只要校验被移除</b>，请求就会变成
 * 500（连库失败），用例立刻失败。</p>
 */
@WebMvcTest(controllers = TradeShardingTestController.class)
@Import({GlobalExceptionHandler.class, TradeShardingHttpTest.UnreachableDataSourceConfiguration.class})
class TradeShardingHttpTest {

    private static final String BODY = "{\"buyerId\":1001,\"sellerId\":2001,\"itemId\":\"item_1\","
            + "\"qty\":1,\"totalAmount\":12.30}";

    @Autowired
    private MockMvc mockMvc;

    @Test
    @DisplayName("缺 created_at → 400 + 1003（data=null），不触发任何数据库连接")
    void missingCreatedAtIsRejectedWith400And1003() throws Exception {
        mockMvc.perform(post("/test/sharding/orders")
                        .header("X-Request-Id", "trace-shard-400")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(BODY))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.PARAM_RANGE))
                .andExpect(jsonPath("$.message").value(ErrorCode.message(ErrorCode.PARAM_RANGE)))
                .andExpect(jsonPath("$.data").value(nullValue()))
                .andExpect(jsonPath("$.traceId").value("trace-shard-400"));
    }

    /** 生产工厂 + 不可达数据源：开 session 不取连接，只有真执行 SQL 才会失败。 */
    @TestConfiguration(proxyBeanMethods = false)
    static class UnreachableDataSourceConfiguration {

        @Bean
        DataSource dataSource() {
            return new DriverManagerDataSource("jdbc:mysql://127.0.0.1:1/trade_it", "root", "");
        }

        @Bean
        MonthlyShardingInterceptor orderMonthlyShardingInterceptor() {
            return new TradeShardingConfiguration().orderMonthlyShardingInterceptor();
        }

        @Bean
        MonthlyShardingInterceptor escrowMonthlyShardingInterceptor() {
            return new TradeShardingConfiguration().escrowMonthlyShardingInterceptor();
        }

        @Bean
        SqlSessionFactory tradeSqlSessionFactory(
                DataSource dataSource,
                @Qualifier("orderMonthlyShardingInterceptor")
                MonthlyShardingInterceptor orderMonthlyShardingInterceptor,
                @Qualifier("escrowMonthlyShardingInterceptor")
                MonthlyShardingInterceptor escrowMonthlyShardingInterceptor) {
            return new TradeDaoSupport(orderMonthlyShardingInterceptor, escrowMonthlyShardingInterceptor)
                    .factory(dataSource);
        }

        @Bean
        OrderDao orderDao(SqlSessionFactory tradeSqlSessionFactory) {
            return new OrderDao(tradeSqlSessionFactory);
        }
    }
}