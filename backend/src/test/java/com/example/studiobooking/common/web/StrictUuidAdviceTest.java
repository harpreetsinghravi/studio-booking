package com.example.studiobooking.common.web;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** With its own controller, so it holds whichever modules an app keeps. */
class StrictUuidAdviceTest {

    private static final String WHOLE = "0192f0a0-0000-7000-8000-00000000000a";

    @RestController
    static class Things {

        @GetMapping("/things/{id}")
        String one(@PathVariable UUID id) {
            return id.toString();
        }

        @GetMapping("/things")
        String list(@RequestParam(required = false) @Nullable UUID owner) {
            return String.valueOf(owner);
        }
    }

    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new Things())
            .setControllerAdvice(new StrictUuidAdvice())
            .build();

    @Test
    void wholeIdsAreTakenInEitherCase() throws Exception {
        mvc.perform(get("/things/{id}", WHOLE.toUpperCase(java.util.Locale.ROOT)))
                .andExpect(content().string(WHOLE));
        mvc.perform(get("/things").param("owner", WHOLE)).andExpect(content().string(WHOLE));
        mvc.perform(get("/things")).andExpect(content().string("null"));
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "1-1-1-1-1",
                "0192f0a0-0000-7000-8000-00000000000",
                WHOLE + "0",
                " " + WHOLE,
                "things",
                // 36 characters that fromString takes for another id
                "0192f0a0a-000-7000-8000-00000000000a",
                "+192f0a0-0000-7000-8000-00000000000a"
            })
    void anythingElseIsABadRequest(String id) throws Exception {
        mvc.perform(get("/things/{id}", id)).andExpect(status().isBadRequest());
        mvc.perform(get("/things").param("owner", id)).andExpect(status().isBadRequest());
    }

    @Test
    void anEmptyFilterIsNotTheSameAsNone() throws Exception {
        mvc.perform(get("/things").param("owner", "")).andExpect(status().isBadRequest());
    }
}
