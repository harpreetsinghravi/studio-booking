package com.example.studiobooking.studio;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.config.TestSecurityImports;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;

/** Web slice: the public studio endpoint, with the real defaults (the fictional pilot identity, NFR-27). */
@WebMvcTest(StudioController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class, StudioConfig.class})
class StudioControllerTest {

    @Autowired
    MockMvc mvc;

    @Test
    @DisplayName("FR-93 anyone can read the studio's identity, contact lines and time zone")
    void should_returnTheStudioToAnonymousCallers() throws Exception {
        mvc.perform(get("/api/v1/studio"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Fig Street Pottery"))
                .andExpect(jsonPath("$.addressLines[0]").value("41 Fig Street"))
                .andExpect(jsonPath("$.addressLines[1]").value("Brooklyn, NY 11201"))
                .andExpect(jsonPath("$.phone").value("(212) 555-0147"))
                .andExpect(jsonPath("$.email").value("hello@example.com"))
                .andExpect(jsonPath("$.timeZone").value("America/New_York"));
    }
}
