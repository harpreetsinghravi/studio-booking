package com.example.studiobooking.accounts;

import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.studiobooking.common.error.ProblemSecurityHandlers;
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

/** Web slice of searchCustomers: access per role and the answer's shape. */
@WebMvcTest(CustomerSearchController.class)
@Import({TestSecurityImports.class, ProblemSecurityHandlers.class})
class CustomerSearchControllerTest {

    private static final String SEARCH = "/api/v1/staff/customers";

    @Autowired
    MockMvc mvc;

    @MockitoBean
    CustomerSearch search;

    @Test
    @DisplayName("AC-24.6 visitors get 401 and customers 403, with no search made")
    void should_refuseOthers() throws Exception {
        mvc.perform(get(SEARCH).param("q", "ruiz")).andExpect(status().isUnauthorized());
        mvc.perform(get(SEARCH).param("q", "ruiz").with(TestPrincipals.customer()))
                .andExpect(status().isForbidden());

        verifyNoInteractions(search);
    }

    @Test
    @DisplayName("AC-24.1 teachers and admins search; without q it is 400")
    void should_answerStaff() throws Exception {
        var match = new CustomerMatch(UUID.randomUUID(), "Ana Ruiz", "ana@example.com");
        when(search.search("ruiz")).thenReturn(new CustomerSearchResult(List.of(match)));

        for (var staff : List.of(TestPrincipals.teacher(), TestPrincipals.admin())) {
            mvc.perform(get(SEARCH).param("q", "ruiz").with(staff))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.content[0].name").value("Ana Ruiz"))
                    .andExpect(jsonPath("$.content[0].email").value("ana@example.com"));
        }
        mvc.perform(get(SEARCH).with(TestPrincipals.teacher())).andExpect(status().isBadRequest());
    }
}
