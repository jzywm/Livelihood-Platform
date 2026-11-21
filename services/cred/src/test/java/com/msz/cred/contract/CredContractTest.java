package com.msz.cred.contract;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

class CredContractTest {

    private static final List<String> PUBLIC_SCHEMAS = List.of(
            "Envelope", "ErrorCode", "PageResult", "TraceId",
            "EvidenceVerifyResult", "IdempotencyConflictDetail");

    @Test
    void publicSchemasAreReferencedNotInlined() throws IOException {
        Path contract = contractPath();
        String text = Files.readString(contract);

        for (String schema : PUBLIC_SCHEMAS) {
            Pattern inline = Pattern.compile("(?m)^    " + schema + ":\\s*$");
            assertThat(inline.matcher(text).find())
                    .as("公共 schema %s 不得在 CRED 契约内内联定义", schema)
                    .isFalse();
        }
        assertThat(text).contains("../../_common/openapi.yaml#/components/");
    }

    @Test
    void allCommonReferencesUseTwoLevelParentPath() throws IOException {
        Path contract = contractPath();
        List<String> commonRefLines = Files.readAllLines(contract).stream()
                .filter(line -> line.contains("$ref"))
                .filter(line -> line.contains("_common/openapi.yaml"))
                .toList();

        assertThat(commonRefLines).isNotEmpty();
        assertThat(commonRefLines).allMatch(
                line -> line.contains("../../_common/openapi.yaml#/components/"));
    }

    /** 契约文件定位（模块内与仓库根两种工作目录皆可）：供同包测试复用，解析逻辑各自实现。 */
    static Path contractPath() {
        Path moduleRelative = Path.of("docs/openapi.yaml");
        return Files.exists(moduleRelative)
                ? moduleRelative
                : Path.of("services/cred/docs/openapi.yaml");
    }
}