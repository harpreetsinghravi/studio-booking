package com.example.studiobooking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import org.junit.jupiter.api.Test;

class ContractScopeTest {

    @Test
    void should_requireEveryOperation_whenNoScopeFileIsGiven() {
        assertThat(ContractScope.parse(List.of()).plannedIn("login")).isNull();
        assertThat(ContractScope.full().active()).isFalse();
    }

    @Test
    void should_tolerateOnlyOperationsOutsideTheCumulativeScope() {
        var scope = ContractScope.parse(List.of("login in -", "", "cancelClass out 3b", "signUp out 2a"));

        assertThat(scope.active()).isTrue();
        assertThat(scope.plannedIn("login")).isNull();
        assertThat(scope.plannedIn("cancelClass")).isEqualTo("3b");
        assertThat(scope.plannedIn("signUp")).isEqualTo("2a");
    }

    @Test
    void should_requireOperationsTheScopeDoesNotKnow() {
        var scope = ContractScope.parse(List.of("cancelClass out 3b"));

        assertThat(scope.plannedIn("somethingElse")).isNull();
        assertThat(scope.plannedIn(null)).isNull();
    }

    @Test
    void should_rejectMalformedLines() {
        assertThatThrownBy(() -> ContractScope.parse(List.of("login maybe 1a")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> ContractScope.parse(List.of("login"))).isInstanceOf(IllegalArgumentException.class);
    }
}
