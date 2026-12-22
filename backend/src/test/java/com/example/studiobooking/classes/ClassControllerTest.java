package com.example.studiobooking.classes;

import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.common.error.NotFoundException;
import com.example.studiobooking.common.error.ProblemSecurityHandlers;
import com.example.studiobooking.common.web.PageResponse;
import com.example.studiobooking.config.TestSecurityImports;
import com.example.studiobooking.support.TestPrincipals;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Web slice of the public endpoints: open to everyone, bounded parameters, 404 for any unknown address. */
@WebMvcTest(ClassController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class})
class ClassControllerTest {

    @Autowired
    MockMvc mvc;

    @MockitoBean
    ClassCatalogue catalogue;

    @Test
    @DisplayName("AC-09.5 a visitor gets the schedule, empty or not, and so does every role")
    void should_beOpenToEveryone() throws Exception {
        when(catalogue.schedule(0, 20))
                .thenReturn(new PageResponse<>(List.of(), new PageResponse.PageMetadata(0, 20, 0, 0)));

        mvc.perform(get("/api/v1/classes"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isEmpty());
        for (var actor : List.of(TestPrincipals.customer(), TestPrincipals.teacher(), TestPrincipals.admin())) {
            mvc.perform(get("/api/v1/classes").with(actor)).andExpect(status().isOk());
        }
    }

    @Test
    @DisplayName("FR-01 bad paging parameters answer 400 without reading anything")
    void should_boundThePage() throws Exception {
        for (var query : new String[] {"size=0", "size=101", "page=-1", "page=x", "page=2147483647&size=100"}) {
            mvc.perform(get("/api/v1/classes?" + query))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.type").value("https://example.com/problems/validation"));
        }
        verifyNoInteractions(catalogue);
    }

    @Test
    @DisplayName("AC-10.3 an unknown or malformed class id answers 404 as a problem")
    void should_answer404() throws Exception {
        var id = UUID.randomUUID();
        when(catalogue.details(id)).thenThrow(new NotFoundException("This class doesn't exist."));

        for (var address : new String[] {id.toString(), "no-such-class"}) {
            mvc.perform(get("/api/v1/classes/" + address))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.type").value("https://example.com/problems/not-found"));
        }
    }
}
