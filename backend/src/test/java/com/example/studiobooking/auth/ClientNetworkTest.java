package com.example.studiobooking.auth;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class ClientNetworkTest {

    @ParameterizedTest
    @CsvSource({
        "2001:db8:1:2::1, 2001:db8:1:2:ffff:abcd:0:9, true",
        "2001:db8:1:2::1, 2001:0db8:0001:0002:0:0:0:1, true",
        "2001:db8:1:2::1, 2001:db8:1:3::1, false",
        "203.0.113.7, 203.0.113.8, false",
        "203.0.113.7, ::ffff:203.0.113.7, true",
    })
    @DisplayName(
            "NFR-12 one IPv6 connection is one client, whichever of its addresses it uses; an IPv4 address is one each")
    void should_countAClientOnce(String one, String other, boolean same) {
        assertThat(ClientNetwork.of(one).equals(ClientNetwork.of(other))).isEqualTo(same);
    }

    @Test
    @DisplayName("something that is not an address is taken as it is")
    void should_keepWhatItCannotRead() {
        assertThat(ClientNetwork.of("unknown")).isEqualTo("unknown");
    }
}
