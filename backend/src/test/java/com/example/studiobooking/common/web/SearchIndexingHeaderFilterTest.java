package com.example.studiobooking.common.web;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class SearchIndexingHeaderFilterTest {

    @Test
    @DisplayName("NFR-29 every response carries X-Robots-Tag: noindex while indexing is off")
    void should_addNoindex() throws Exception {
        var response = new MockHttpServletResponse();

        new SearchIndexingHeaderFilter(false).doFilter(new MockHttpServletRequest(), response, new MockFilterChain());

        assertThat(response.getHeaders("X-Robots-Tag")).containsExactly("noindex");
    }

    @Test
    @DisplayName("NFR-29 the header is absent once indexing is switched on (A4)")
    void should_omitWhenIndexingAllowed() throws Exception {
        var response = new MockHttpServletResponse();

        new SearchIndexingHeaderFilter(true).doFilter(new MockHttpServletRequest(), response, new MockFilterChain());

        assertThat(response.getHeaderNames()).doesNotContain("X-Robots-Tag");
    }
}
