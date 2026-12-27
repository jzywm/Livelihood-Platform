package com.msz.gateway.perf;

import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.Timestamp;
import java.util.List;

/**
 * perf 库只读访问（design D4）：仅查询压测轮次，不承载任何写入。
 *
 * <p>写入由 {@code perf/scripts/load-perf-run.mjs} 生成幂等 SQL 后经 MySQL 客户端执行（design D5），
 * 网关侧不开放导入能力，保持「只做读」的边界。</p>
 */
public class PerfRunReadRepository {

    private static final String LIST_RUNS_SQL =
            "SELECT run_id, scenario_name, started_at, ended_at, concurrency, duration_seconds, "
                    + "target_env, conclusion FROM perf_run ORDER BY started_at DESC, run_id ASC";

    private final JdbcTemplate jdbcTemplate;

    public PerfRunReadRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    /** 按开始时间倒序返回全部轮次摘要。 */
    public List<PerfRunView> listRuns() {
        return jdbcTemplate.query(LIST_RUNS_SQL, (rs, rowNum) -> new PerfRunView(
                rs.getString("run_id"),
                rs.getString("scenario_name"),
                iso(rs.getTimestamp("started_at")),
                iso(rs.getTimestamp("ended_at")),
                (Integer) rs.getObject("concurrency", Integer.class),
                (Integer) rs.getObject("duration_seconds", Integer.class),
                rs.getString("target_env"),
                rs.getString("conclusion")));
    }

    /** DATETIME 按 UTC 解释后输出 ISO-8601；空值原样返回 null。 */
    static String iso(Timestamp timestamp) {
        return timestamp == null ? null : timestamp.toInstant().toString();
    }
}
