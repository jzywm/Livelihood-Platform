package com.msz.gateway.perf;

import com.msz.common.api.ErrorCode;
import com.msz.common.api.Envelope;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.test.web.reactive.server.WebTestClient;
import reactor.core.publisher.Mono;

import java.net.InetSocketAddress;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 任务 5.1/5.2：perf 只读接口 200/404/503 语义单测。 */
class GatewayPerfControllerTest {

    private GatewayPerfController controller(Optional<PerfRunReadRepository> repo) {
        return new GatewayPerfController(List.of("127.0.0.1", "10.0.0.0/8"), repo, true);
    }

    private MockServerWebExchange exchange(String remoteIp) {
        MockServerHttpRequest.BaseBuilder<?> builder = MockServerHttpRequest.get("/gateway/perf/runs");
        if (remoteIp != null) {
            builder.remoteAddress(new InetSocketAddress(remoteIp, 40000));
        }
        return MockServerWebExchange.from(builder.build());
    }

    @Test
    void returnsRunSummariesAs200() {
        PerfRunReadRepository repo = mock(PerfRunReadRepository.class);
        when(repo.listRuns()).thenReturn(List.of(new PerfRunView(
                "run-1", "recommend", "2026-12-17T01:02:03.400Z", null, 10, 300, "local", "PASS")));

        GatewayPerfController controller = controller(Optional.of(repo));
        WebTestClient.bindToController(controller).build()
                .get().uri("/gateway/perf/runs")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.runs[0].runId").isEqualTo("run-1")
                .jsonPath("$.runs[0].scenarioName").isEqualTo("recommend")
                .jsonPath("$.runs[0].startedAt").isEqualTo("2026-12-17T01:02:03.400Z")
                .jsonPath("$.runs[0].endedAt").doesNotExist()
                .jsonPath("$.runs[0].concurrency").isEqualTo(10)
                .jsonPath("$.runs[0].durationSeconds").isEqualTo(300)
                .jsonPath("$.runs[0].targetEnv").isEqualTo("local")
                .jsonPath("$.runs[0].conclusion").isEqualTo("PASS");
    }

    @Test
    void emptyRunListStillReturns200() {
        PerfRunReadRepository repo = mock(PerfRunReadRepository.class);
        when(repo.listRuns()).thenReturn(List.of());

        WebTestClient.bindToController(controller(Optional.of(repo))).build()
                .get().uri("/gateway/perf/runs")
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.runs").isArray()
                .jsonPath("$.runs").isEmpty();
    }

    @Test
    void nonInternalSourceGets404And3006() {
        PerfRunReadRepository repo = mock(PerfRunReadRepository.class);
        GatewayPerfController controller = controller(Optional.of(repo));

        ResponseEntity<Object> response = controller.runs(exchange("8.8.8.8")).block();

        assertThat(response).isNotNull();
        assertThat(response.getStatusCode().value()).isEqualTo(404);
        assertThat(response.getBody()).isInstanceOf(Envelope.class);
        assertThat(((Envelope<?>) response.getBody()).code()).isEqualTo(ErrorCode.OBJECT_NOT_FOUND);
    }

    @Test
    void missingDataSourceReturns503And5003() {
        GatewayPerfController controller = controller(Optional.empty());

        WebTestClient.bindToController(controller).build()
                .get().uri("/gateway/perf/runs")
                .exchange()
                .expectStatus().isEqualTo(503)
                .expectBody()
                .jsonPath("$.code").isEqualTo(ErrorCode.GATEWAY_UNAVAILABLE);
    }

    @Test
    void disabledPerfReturns503EvenIfRepositoryIsPresent() {
        PerfRunReadRepository repo = mock(PerfRunReadRepository.class);
        GatewayPerfController controller = new GatewayPerfController(
                List.of("127.0.0.1"), Optional.of(repo), false);

        WebTestClient.bindToController(controller).build()
                .get().uri("/gateway/perf/runs")
                .exchange()
                .expectStatus().isEqualTo(503)
                .expectBody()
                .jsonPath("$.code").isEqualTo(ErrorCode.GATEWAY_UNAVAILABLE);
    }

    @Test
    void databaseFailureReturns503And5003WithoutLeakingError() {
        PerfRunReadRepository repo = mock(PerfRunReadRepository.class);
        when(repo.listRuns()).thenThrow(new DataAccessResourceFailureException("db down"));
        GatewayPerfController controller = controller(Optional.of(repo));

        ResponseEntity<Object> response = controller.runs(exchange(null)).block();

        assertThat(response).isNotNull();
        assertThat(response.getStatusCode().value()).isEqualTo(503);
        Envelope<?> envelope = (Envelope<?>) response.getBody();
        assertThat(envelope).isNotNull();
        assertThat(envelope.code()).isEqualTo(ErrorCode.GATEWAY_UNAVAILABLE);
        assertThat(envelope.message()).doesNotContain("db down");
    }

    @Test
    void nullRemoteAddressIsNotRejectedByController() {
        PerfRunReadRepository repo = mock(PerfRunReadRepository.class);
        when(repo.listRuns()).thenReturn(List.of());

        ResponseEntity<Object> response = controller(Optional.of(repo)).runs(exchange(null)).block();

        assertThat(response).isNotNull();
        assertThat(response.getStatusCode().value()).isEqualTo(200);
    }
}
