package com.msz.cred.infrastructure.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class StubPortsTest {

    @Test
    void aicoreStubReturnsRecognizableTaskId() {
        assertThat(new StubAicorePort().submitOcr("cert/license.jpg", "LICENSE"))
                .isEqualTo("stub-ocr:LICENSE:cert/license.jpg");
    }

    @Test
    void empStubReturnsEmptyHistory() {
        assertThat(new StubEmpPort().employmentHistory("p_1")).isEmpty();
    }

    @Test
    void traceStubReturnsEmptyTrust() {
        assertThat(new StubTracePort().trusted("s_1")).isEmpty();
    }

    @Test
    void dashStubIsNoOp() {
        new StubDashPort().pushAlert("alert-1", java.util.List.of("REGULATOR"));
    }

    @Test
    void ossStubOnlyChecksObjectKey() {
        StubOssPort port = new StubOssPort();

        assertThat(port.exists("cert/a.jpg")).isTrue();
        assertThat(port.exists(" ")).isFalse();
        assertThat(port.signedUrl("cert/a.jpg")).isEqualTo("stub://cert/a.jpg");
    }
}