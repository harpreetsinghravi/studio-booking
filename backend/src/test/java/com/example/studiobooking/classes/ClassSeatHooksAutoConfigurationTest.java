package com.example.studiobooking.classes;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

class ClassSeatHooksAutoConfigurationTest {

    private final ApplicationContextRunner context = new ApplicationContextRunner()
            .withConfiguration(AutoConfigurations.of(ClassSeatHooksAutoConfiguration.class));

    @Test
    void should_offerANoOp() {
        context.run(running -> {
            var hooks = running.getBean(ClassSeatHooks.class);
            var snapshot =
                    new ClassSeatSnapshot(UUID.randomUUID(), 6, 0, 0, ClassStatus.SCHEDULED, Instant.EPOCH, null);
            assertThatCode(() -> {
                        hooks.beforeClassCancelled(snapshot, Instant.EPOCH, UUID.randomUUID());
                        hooks.afterCapacityIncreased(snapshot, Instant.EPOCH, UUID.randomUUID());
                    })
                    .doesNotThrowAnyException();
        });
    }

    @Test
    void should_giveWayToARealImplementation() {
        var real = new ClassSeatHooks() {
            @Override
            public void beforeClassCancelled(ClassSeatSnapshot snapshot, Instant now, UUID actor) {}

            @Override
            public void afterCapacityIncreased(ClassSeatSnapshot snapshot, Instant now, UUID actor) {}
        };

        context.withBean("booking", ClassSeatHooks.class, () -> real)
                .run(running ->
                        assertThat(running.getBean(ClassSeatHooks.class)).isSameAs(real));
    }
}
