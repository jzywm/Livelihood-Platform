package com.msz.gateway.perf;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;

import java.sql.ResultSet;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 任务 5.1：perf 只读仓储的 SQL、列映射与时间转换单测（不连真实库）。 */
class PerfRunReadRepositoryTest {

    @Test
    @SuppressWarnings("unchecked")
    void mapsRowToViewAndFormatsUtcTimestamps() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        ResultSet rs = mock(ResultSet.class);
        when(rs.getString("run_id")).thenReturn("run-1");
        when(rs.getString("scenario_name")).thenReturn("recommend-read");
        when(rs.getTimestamp("started_at")).thenReturn(Timestamp.from(Instant.parse("2026-12-17T01:02:03.400Z")));
        when(rs.getTimestamp("ended_at")).thenReturn(Timestamp.from(Instant.parse("2026-12-17T01:07:03.400Z")));
        when(rs.getObject("concurrency", Integer.class)).thenReturn(10);
        when(rs.getObject("duration_seconds", Integer.class)).thenReturn(300);
        when(rs.getString("target_env")).thenReturn("local");
        when(rs.getString("conclusion")).thenReturn("PASS");

        when(jdbc.query(anyString(), any(RowMapper.class))).thenAnswer(inv -> {
            RowMapper<PerfRunView> mapper = inv.getArgument(1);
            return List.of(mapper.mapRow(rs, 0));
        });

        List<PerfRunView> runs = new PerfRunReadRepository(jdbc).listRuns();

        assertThat(runs).hasSize(1);
        PerfRunView view = runs.get(0);
        assertThat(view.runId()).isEqualTo("run-1");
        assertThat(view.scenarioName()).isEqualTo("recommend-read");
        assertThat(view.startedAt()).isEqualTo("2026-12-17T01:02:03.400Z");
        assertThat(view.endedAt()).isEqualTo("2026-12-17T01:07:03.400Z");
        assertThat(view.concurrency()).isEqualTo(10);
        assertThat(view.durationSeconds()).isEqualTo(300);
        assertThat(view.targetEnv()).isEqualTo("local");
        assertThat(view.conclusion()).isEqualTo("PASS");

        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(jdbc).query(sql.capture(), any(RowMapper.class));
        assertThat(sql.getValue())
                .contains("FROM perf_run")
                .contains("ORDER BY started_at DESC, run_id ASC");
    }

    @Test
    void endedAtAndMissingFieldsTolerateNull() {
        assertThat(PerfRunReadRepository.iso(null)).isNull();
        assertThat(PerfRunReadRepository.iso(
                Timestamp.from(Instant.parse("2026-12-17T01:02:03.400Z"))))
                .isEqualTo("2026-12-17T01:02:03.400Z");
    }
}
