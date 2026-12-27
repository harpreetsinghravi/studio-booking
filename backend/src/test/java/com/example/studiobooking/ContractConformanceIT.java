package com.example.studiobooking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.common.web.OwnAccountHeader;
import com.example.studiobooking.support.IntegrationTest;
import io.swagger.v3.core.util.Yaml31;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.Operation;
import io.swagger.v3.oas.models.PathItem;
import io.swagger.v3.oas.models.media.MediaType;
import io.swagger.v3.oas.models.media.Schema;
import io.swagger.v3.oas.models.parameters.Parameter;
import io.swagger.v3.oas.models.responses.ApiResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Gate G4 (contract conformance). The contract (docs/design/api/openapi.yaml) is the source of truth; this test
 * compares it with the OpenAPI document springdoc generates from the running code and fails on drift:
 * <ul>
 *   <li>every contract operation exists with the same method, path and operationId, and no undocumented
 *       operation exists;
 *   <li>path and query parameters match (name, location, required, type, enum values);
 *   <li>the contract's success status codes are returned;
 *   <li>request and success-response bodies match structurally after resolving $refs: property names, types,
 *       enum values and array items, plus required properties for request bodies.
 * </ul>
 * Schema names, descriptions, formats and documented error responses are not compared (springdoc can't infer
 * them; the contract documents them for the client). The runtime document is written to target/openapi/.
 * <p>Slice scope: with GATE_SCOPE=on (slice/pr gates) an operation that is not in the cumulative scope may be missing
 * (reported as planned); "implemented but not in the contract" and all parameter/body drift always fail. The release
 * gate runs with full scope. See {@link ContractScope}.
 */
@IntegrationTest
class ContractConformanceIT {

    private static final Path CONTRACT = Path.of("..", "docs", "design", "api", "openapi.yaml");

    @Autowired
    MockMvc mvc;

    @Test
    void runtimeApiMatchesTheContract() throws Exception {
        var runtimeYaml = mvc.perform(get("/v3/api-docs.yaml"))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();
        var target = Path.of("target", "openapi", "runtime.yaml");
        Files.createDirectories(target.getParent());
        Files.writeString(target, runtimeYaml);

        var contract = Yaml31.mapper().readValue(CONTRACT.toFile(), OpenAPI.class);
        var runtime = Yaml31.mapper().readValue(runtimeYaml, OpenAPI.class);

        var scope = ContractScope.fromEnvironment();
        var planned = new TreeMap<String, String>();
        var drift = new Comparison(contract, runtime, scope, planned).run();
        if (!planned.isEmpty()) {
            System.out.println("ContractConformanceIT scope (" + scope.describe() + "), not required yet:");
            planned.forEach((key, increment) -> System.out.println("  planned (increment " + increment + "): " + key));
        }
        assertThat(drift)
                .as("Contract drift (fix the code or change the contract first)")
                .isEmpty();
    }

    /** ADR-009: the comparison leaves headers out, so this one is looked for by itself. */
    @Test
    void changesToOnesOwnDataDeclareTheAccountHeader() throws Exception {
        var runtime = Yaml31.mapper()
                .readValue(
                        mvc.perform(get("/v3/api-docs.yaml"))
                                .andExpect(status().isOk())
                                .andReturn()
                                .getResponse()
                                .getContentAsString(),
                        OpenAPI.class);
        var declaring = new TreeMap<String, Boolean>();
        runtime.getPaths().forEach((path, item) -> {
            if (path.startsWith("/api/v1/me/")) {
                item.readOperationsMap().forEach((method, operation) -> {
                    if (method != PathItem.HttpMethod.GET) {
                        declaring.put(method + " " + path, requiresAccountHeader(operation));
                    }
                });
            }
        });

        assertThat(declaring).hasSizeGreaterThanOrEqualTo(4).doesNotContainValue(false);
    }

    private static boolean requiresAccountHeader(Operation operation) {
        return operation.getParameters() != null
                && operation.getParameters().stream()
                        .anyMatch(parameter -> "header".equals(parameter.getIn())
                                && OwnAccountHeader.NAME.equals(parameter.getName())
                                && Boolean.TRUE.equals(parameter.getRequired()));
    }

    private record Op(String method, String path, Operation operation) {
        String key() {
            return method + " " + path;
        }
    }

    private static final class Comparison {

        private final OpenAPI contract;
        private final OpenAPI runtime;
        private final ContractScope scope;
        private final Map<String, String> planned;
        private final List<String> drift = new ArrayList<>();

        Comparison(OpenAPI contract, OpenAPI runtime, ContractScope scope, Map<String, String> planned) {
            this.contract = contract;
            this.runtime = runtime;
            this.scope = scope;
            this.planned = planned;
        }

        List<String> run() {
            var base = contract.getServers() == null || contract.getServers().isEmpty()
                    ? ""
                    : contract.getServers().getFirst().getUrl();
            var expected = operations(contract, base);
            var actual = operations(runtime, "");
            for (var entry : expected.entrySet()) {
                if (!actual.containsKey(entry.getKey())) {
                    // Only operations outside the cumulative slice scope may be missing; in-scope ones are drift.
                    var increment = scope.plannedIn(entry.getValue().operation().getOperationId());
                    if (increment == null) {
                        drift.add(entry.getKey() + ": in the contract but not implemented");
                    } else {
                        planned.put(entry.getKey(), increment);
                    }
                }
            }
            for (var key : actual.keySet()) {
                if (!expected.containsKey(key)) {
                    drift.add(key + ": implemented but not in the contract");
                }
            }
            expected.forEach((key, op) -> {
                var other = actual.get(key);
                if (other != null) {
                    compareOperation(key, op.operation(), other.operation());
                }
            });
            return drift;
        }

        private static Map<String, Op> operations(OpenAPI api, String base) {
            var result = new TreeMap<String, Op>();
            api.getPaths()
                    .forEach((path, item) -> item.readOperationsMap().forEach((method, operation) -> {
                        var op = new Op(method.name(), base + path, operation);
                        result.put(op.key(), op);
                    }));
            return result;
        }

        private void compareOperation(String key, Operation expected, Operation actual) {
            if (!Objects.equals(expected.getOperationId(), actual.getOperationId())) {
                drift.add(key + ": operationId " + actual.getOperationId() + ", contract " + expected.getOperationId());
            }
            var expectedParams = parameters(contract, expected.getParameters(), key);
            var actualParams = parameters(runtime, actual.getParameters(), key);
            if (!expectedParams.equals(actualParams)) {
                var missing = new TreeSet<>(expectedParams);
                missing.removeAll(actualParams);
                var extra = new TreeSet<>(actualParams);
                extra.removeAll(expectedParams);
                drift.add(key + ": parameters in the contract only " + missing + ", in the code only " + extra);
            }
            var expectedBody = expected.getRequestBody() == null
                    ? null
                    : jsonSchema(expected.getRequestBody().getContent());
            var actualBody = actual.getRequestBody() == null
                    ? null
                    : jsonSchema(actual.getRequestBody().getContent());
            compareSchema(key + " request", expectedBody, actualBody, true);

            expected.getResponses().forEach((code, response) -> {
                if (!code.startsWith("2")) {
                    return;
                }
                ApiResponse actualResponse = actual.getResponses().get(code);
                if (actualResponse == null) {
                    drift.add(key + ": returns " + actual.getResponses().keySet() + ", contract " + code);
                    return;
                }
                compareSchema(
                        key + " " + code + " response",
                        jsonSchema(resolve(contract, response).getContent()),
                        jsonSchema(actualResponse.getContent()),
                        false);
            });
        }

        /** Path and query parameters as "in:name:required:type:enum". Headers are checked by tests, not here. */
        private Set<String> parameters(OpenAPI api, @Nullable List<Parameter> parameters, String key) {
            var result = new TreeSet<String>();
            var all = new ArrayList<Parameter>();
            if (parameters != null) {
                all.addAll(parameters);
            }
            if (api == contract) {
                var pathItem = pathItemFor(key);
                if (pathItem != null && pathItem.getParameters() != null) {
                    all.addAll(pathItem.getParameters());
                }
            }
            for (var parameter : all) {
                var p = resolve(api, parameter);
                if ("path".equals(p.getIn()) || "query".equals(p.getIn())) {
                    var schema = p.getSchema() == null ? null : resolve(api, p.getSchema());
                    result.add(p.getIn() + ":" + p.getName() + ":" + Boolean.TRUE.equals(p.getRequired()) + ":"
                            + (schema == null ? "" : type(schema) + enumValues(schema)));
                }
            }
            return result;
        }

        private @Nullable PathItem pathItemFor(String key) {
            var base = contract.getServers().getFirst().getUrl();
            var path = key.substring(key.indexOf(' ') + 1).substring(base.length());
            return contract.getPaths().get(path);
        }

        private void compareSchema(
                String where, @Nullable Schema<?> expected, @Nullable Schema<?> actual, boolean request) {
            if (expected == null && actual == null) {
                return;
            }
            if (expected == null || actual == null) {
                drift.add(where + ": body " + (expected == null ? "not in the contract" : "missing in the code"));
                return;
            }
            var e = flattenAllOf(contract, unwrapNullable(contract, resolve(contract, expected)));
            var a = flattenAllOf(runtime, unwrapNullable(runtime, resolve(runtime, actual)));
            if (!Objects.equals(type(e), type(a))) {
                drift.add(where + ": type " + type(a) + ", contract " + type(e));
                return;
            }
            if (e.getEnum() != null || a.getEnum() != null) {
                var ee = enumValues(e);
                var ae = enumValues(a);
                if (!ee.equals(ae)) {
                    drift.add(where + ": enum " + ae + ", contract " + ee);
                }
            }
            if ("array".equals(type(e))) {
                compareSchema(where + "[]", e.getItems(), a.getItems(), request);
            }
            if ("object".equals(type(e))) {
                var ep = properties(e);
                var ap = properties(a);
                if (!ep.keySet().equals(ap.keySet())) {
                    drift.add(where + ": properties " + ap.keySet() + ", contract " + ep.keySet());
                }
                if (request) {
                    var er = new TreeSet<>(Objects.requireNonNullElse(e.getRequired(), List.<String>of()));
                    var ar = new TreeSet<>(Objects.requireNonNullElse(a.getRequired(), List.<String>of()));
                    if (!er.equals(ar)) {
                        drift.add(where + ": required " + ar + ", contract " + er);
                    }
                }
                ep.forEach((name, schema) -> {
                    if (ap.containsKey(name)) {
                        compareSchema(where + "." + name, schema, ap.get(name), request);
                    }
                });
            }
        }

        private static @Nullable Schema<?> jsonSchema(@Nullable Map<String, MediaType> content) {
            if (content == null || content.isEmpty()) {
                return null;
            }
            var media = content.getOrDefault(
                    "application/json", content.values().iterator().next());
            return media.getSchema();
        }

        @SuppressWarnings("rawtypes")
        private static Map<String, Schema> properties(Schema<?> schema) {
            return Objects.requireNonNullElse(schema.getProperties(), Map.of());
        }

        private static Set<String> enumValues(Schema<?> schema) {
            return schema.getEnum() == null
                    ? Set.of()
                    : schema.getEnum().stream().map(String::valueOf).collect(Collectors.toCollection(TreeSet::new));
        }

        private static @Nullable String type(Schema<?> schema) {
            if (schema.getTypes() != null && !schema.getTypes().isEmpty()) {
                return schema.getTypes().stream()
                        .filter(t -> !"null".equals(t))
                        .findFirst()
                        .orElse(null);
            }
            if (schema.getType() != null) {
                return schema.getType();
            }
            return schema.getProperties() != null ? "object" : null;
        }

        /**
         * OpenAPI 3.1 writes "a string or null" as {@code oneOf: [X, {type: 'null'}]} while springdoc emits
         * {@code type: [string, 'null']}. Both mean "X, or null", so compare the non-null branch (app-local change to
         * the pack's check, needed by StaffAccount.email; nothing else is relaxed).
         */
        private static Schema<?> unwrapNullable(OpenAPI api, Schema<?> schema) {
            var oneOf = schema.getOneOf();
            if (oneOf == null || oneOf.size() != 2) {
                return schema;
            }
            var branches = oneOf.stream().filter(branch -> !isNullType(branch)).toList();
            return branches.size() == 1 ? unwrapNullable(api, resolve(api, branches.getFirst())) : schema;
        }

        /**
         * The contract builds ClassDetails as {@code allOf: [ClassSummary, {...}]}; springdoc emits one flat object.
         * Compare the union of the branches, so every property of both is still checked (app-local addition to the
         * pack's check).
         */
        @SuppressWarnings("rawtypes")
        private static Schema<?> flattenAllOf(OpenAPI api, Schema<?> schema) {
            if (schema.getAllOf() == null) {
                return schema;
            }
            var properties = new TreeMap<String, Schema>();
            var required = new TreeSet<String>();
            for (Schema<?> branch : schema.getAllOf()) {
                var flat = flattenAllOf(api, resolve(api, branch));
                properties.putAll(properties(flat));
                if (flat.getRequired() != null) {
                    required.addAll(flat.getRequired());
                }
            }
            var merged = new Schema<>();
            merged.setType("object");
            merged.setProperties(new TreeMap<>(properties));
            merged.setRequired(List.copyOf(required));
            return merged;
        }

        private static boolean isNullType(Schema<?> schema) {
            return "null".equals(schema.getType())
                    || (schema.getTypes() != null
                            && schema.getTypes().contains("null")
                            && schema.getTypes().size() == 1);
        }

        private static Schema<?> resolve(OpenAPI api, Schema<?> schema) {
            var ref = schema.get$ref();
            if (ref == null) {
                return schema;
            }
            var name = ref.substring(ref.lastIndexOf('/') + 1);
            return resolve(api, api.getComponents().getSchemas().get(name));
        }

        private static Parameter resolve(OpenAPI api, Parameter parameter) {
            var ref = parameter.get$ref();
            return ref == null
                    ? parameter
                    : api.getComponents().getParameters().get(ref.substring(ref.lastIndexOf('/') + 1));
        }

        private static ApiResponse resolve(OpenAPI api, ApiResponse response) {
            var ref = response.get$ref();
            return ref == null
                    ? response
                    : api.getComponents().getResponses().get(ref.substring(ref.lastIndexOf('/') + 1));
        }
    }
}
