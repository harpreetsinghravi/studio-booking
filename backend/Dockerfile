# syntax=docker/dockerfile:1
# API image: build with the Maven Wrapper, run the layered Spring Boot jar on a JRE as a non-root user.
FROM eclipse-temurin:25-jdk-alpine AS build
WORKDIR /workspace
COPY .mvn/ .mvn/
COPY mvnw pom.xml spotbugs-exclude.xml ./
# A fresh CI runner downloads Maven and every dependency; Maven Central sometimes answers 429 (PD-27). Four attempts.
RUN --mount=type=cache,target=/root/.m2 \
    for wait in 15 45 90 0; do \
      ./mvnw -B -q dependency:go-offline && exit 0; \
      [ "$wait" = 0 ] || { echo "Dependency download failed; next attempt in ${wait}s"; sleep "$wait"; }; \
    done; exit 1
COPY src/ src/
# Tests and static checks run in CI (gate.sh), not in the image build. Same attempts as above: a cached dependency layer
# doesn't bring the cache mount with it, so on a fresh runner this step downloads everything again.
RUN --mount=type=cache,target=/root/.m2 \
    for wait in 15 45 90 0; do \
      ./mvnw -B -q package -DskipTests -Dspotless.check.skip=true -Djacoco.skip=true && break; \
      [ "$wait" = 0 ] && exit 1; \
      echo "Build failed; next attempt in ${wait}s"; sleep "$wait"; \
    done \
    && java -Djarmode=tools -jar target/backend-*.jar extract --layers --launcher --destination extracted

FROM eclipse-temurin:25-jre-alpine
# Upstream base images lag Alpine security fixes: apply them at build time (CI rebuilds per commit and nightly).
RUN apk upgrade --no-cache \
    && addgroup -S -g 10001 app && adduser -S -u 10001 -G app app \
    && mkdir -p /var/lib/studio-booking/closure-log && chown app:app /var/lib/studio-booking/closure-log
WORKDIR /app
# Least-changing layers first, so rebuilds reuse cached dependency layers.
COPY --from=build /workspace/extracted/dependencies/ ./
COPY --from=build /workspace/extracted/spring-boot-loader/ ./
COPY --from=build /workspace/extracted/snapshot-dependencies/ ./
COPY --from=build /workspace/extracted/application/ ./
USER 10001:10001
EXPOSE 8080
ENV SPRING_PROFILES_ACTIVE=prod \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75 -XX:+ExitOnOutOfMemoryError"
HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=5 \
    CMD wget -qO- http://127.0.0.1:8080/actuator/health/liveness >/dev/null || exit 1
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
