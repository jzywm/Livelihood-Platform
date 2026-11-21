package com.msz.cred.structure;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

class CredStructureTest {

    private static final Set<String> TOP_LEVEL_PACKAGES = Set.of(
            "application", "config", "controller", "domain",
            "infrastructure", "repository", "pojo");

    @Test
    void hasSevenTopLevelPackagesAndPojoSubpackages() {
        Path root = root();

        assertThat(Files.isDirectory(root)).isTrue();
        for (String pkg : TOP_LEVEL_PACKAGES) {
            assertThat(Files.isDirectory(root.resolve(pkg)))
                    .as("缺少顶层包 %s", pkg)
                    .isTrue();
        }
        for (String sub : List.of("bo", "dto", "entity", "vo")) {
            assertThat(Files.isDirectory(root.resolve("pojo").resolve(sub)))
                    .as("缺少 pojo/%s", sub)
                    .isTrue();
        }
    }

    @Test
    void rootContainsOnlyApplicationClass() throws IOException {
        try (Stream<Path> files = Files.list(root())) {
            List<String> javaFiles = files
                    .filter(Files::isRegularFile)
                    .map(p -> p.getFileName().toString())
                    .filter(name -> name.endsWith(".java"))
                    .toList();
            assertThat(javaFiles).containsExactly("CredApplication.java");
        }
    }

    @Test
    void domainHasNoFrameworkImports() throws IOException {
        Path domain = root().resolve("domain");
        try (Stream<Path> files = Files.walk(domain)) {
            List<String> violations = files
                    .filter(Files::isRegularFile)
                    .filter(p -> p.toString().endsWith(".java"))
                    .filter(CredStructureTest::importsFramework)
                    .map(Path::toString)
                    .toList();
            assertThat(violations).as("domain 不得依赖框架类型").isEmpty();
        }
    }

    @Test
    void doesNotCopyCommonPackageIntoService() {
        assertThat(Files.exists(root().resolve("common"))).isFalse();
    }

    @Test
    void pojoDoesNotImportOuterLayers() throws IOException {
        Path pojo = root().resolve("pojo");
        try (Stream<Path> files = Files.walk(pojo)) {
            List<String> violations = files
                    .filter(Files::isRegularFile)
                    .filter(p -> p.toString().endsWith(".java"))
                    .filter(CredStructureTest::pojoImportsOuterLayer)
                    .map(Path::toString)
                    .collect(Collectors.toList());
            assertThat(violations).isEmpty();
        }
    }

    private static boolean importsFramework(Path file) {
        try {
            String text = Files.readString(file);
            return text.contains("org.springframework")
                    || text.contains("jakarta.servlet")
                    || text.contains("java.sql");
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static boolean pojoImportsOuterLayer(Path file) {
        try {
            String text = Files.readString(file);
            return text.contains("import com.msz.cred.application")
                    || text.contains("import com.msz.cred.controller")
                    || text.contains("import com.msz.cred.repository")
                    || text.contains("import com.msz.cred.infrastructure")
                    || text.contains("import com.msz.cred.config");
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static Path root() {
        Path moduleRelative = Path.of("src/main/java/com/msz/cred");
        return Files.exists(moduleRelative)
                ? moduleRelative
                : Path.of("services/cred/src/main/java/com/msz/cred");
    }
}