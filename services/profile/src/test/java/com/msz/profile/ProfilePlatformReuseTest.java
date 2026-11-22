package com.msz.profile;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.api.ApiConventions;
import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.api.PageResult;
import com.msz.common.idgen.DefaultIdGenMetrics;
import com.msz.common.idgen.IdGenerator;
import com.msz.common.idgen.SegmentSource;
import com.msz.common.idgen.SnowflakeIdGenerator;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 公共件复用用例（任务 1.3）：{@code Envelope} / {@code ErrorCode} / {@code PageResult} /
 * {@code infra-idgen} 一律取 {@code services/_common}，本服务不另立一套。
 *
 * <p>分页夹紧与雪花发号都在本模块类路径上真实执行，证明依赖接线可用；发号用号段替身，
 * 不连 MySQL（design D10：无外部库也能绿）。</p>
 */
class ProfilePlatformReuseTest {

    @Test
    @DisplayName("复用 PageResult：pageSize 超限夹紧到平台上限、页码缺失回落默认值")
    void reusesPageResultWithPlatformClamp() {
        PageResult<String> page = new PageResult<>(List.of("item"), 1L, 0, 999);

        assertThat(page.page()).isEqualTo(ApiConventions.DEFAULT_PAGE);
        assertThat(page.pageSize()).isEqualTo(ApiConventions.MAX_PAGE_SIZE);
        assertThat(page.list()).containsExactly("item");
        assertThat(page.total()).isEqualTo(1L);
    }

    @Test
    @DisplayName("复用 Envelope / ErrorCode：成功信封 code=0，失败信封取默认文案且 data=null")
    void reusesEnvelopeAndErrorCode() {
        Envelope<String> ok = Envelope.ok("payload", "trace-ok");
        assertThat(ok.code()).isEqualTo(ErrorCode.OK);
        assertThat(ok.message()).isEqualTo(ErrorCode.message(ErrorCode.OK));
        assertThat(ok.data()).isEqualTo("payload");

        Envelope<Object> fail = Envelope.fail(ErrorCode.FORBIDDEN, ErrorCode.message(ErrorCode.FORBIDDEN), "trace-err");
        assertThat(fail.code()).isEqualTo(ErrorCode.FORBIDDEN);
        assertThat(fail.message()).isEqualTo("无权限 / 越权");
        assertThat(fail.data()).isNull();
    }

    @Test
    @DisplayName("复用 infra-idgen：雪花轨在本模块类路径上直接发号，不需要数据库")
    void reusesInfraIdGen() {
        SegmentSource segmentStub = bizTag -> new long[] {1L, 1000L};
        IdGenerator generator = new SnowflakeIdGenerator(
                0,
                System::currentTimeMillis,
                segmentStub,
                (level, message) -> {
                    // 告警通道由部署侧接入，测试不关心
                },
                new DefaultIdGenMetrics(),
                new SnowflakeIdGenerator.Config());

        long first = generator.nextId();
        long second = generator.nextId();

        assertThat(first).isPositive();
        assertThat(second).isGreaterThan(first);
        assertThat(generator.mode()).isEqualTo("snowflake");
    }
}