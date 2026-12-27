package com.example.studiobooking.accounts;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestPrincipals;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** FR-71, FR-90, AC-24.3, AC-24.5: the customer search on the whole application, and the indexes it uses. */
@IntegrationTest
class CustomerSearchIT {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    MockMvc mvc;

    @Autowired
    TestAccounts accounts;

    @Autowired
    com.example.studiobooking.support.MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    javax.sql.DataSource dataSource;

    private UUID mira;

    @BeforeEach
    void setUp() {
        accounts.reset();
        clock.reset();
        mira = accounts.active("mira@example.com", "Mira Ruiz", Role.TEACHER);
        accounts.customer("ana@example.com", "Ana Ruiz", true);
        accounts.customer("eve.ruiz@example.com", "Eve Novak", false);
    }

    private record Answer(int status, JsonNode body) {}

    private Answer search(String q) throws Exception {
        var response = mvc.perform(get("/api/v1/staff/customers")
                        .param("q", q)
                        .with(TestPrincipals.signedInAt(mira, Role.TEACHER, clock.instant()))
                        .with(csrf()))
                .andReturn()
                .getResponse();
        return new Answer(response.getStatus(), JSON.readTree(response.getContentAsString()));
    }

    private List<String> names(String q) throws Exception {
        var answer = search(q);
        assertThat(answer.status()).as(answer.body().toString()).isEqualTo(200);
        var names = new ArrayList<String>();
        answer.body().get("content").forEach(row -> names.add(row.get("name").asString()));
        return names;
    }

    @Test
    @DisplayName("AC-24.1 RULE-16 by part of name or email, any capitals; Active customers only, name and email only")
    void should_findActiveCustomers() throws Exception {
        assertThat(names("ruiz")).containsExactly("Ana Ruiz");
        assertThat(names("RUIZ")).containsExactly("Ana Ruiz");
        assertThat(names(" ana@Ex ")).containsExactly("Ana Ruiz");
        assertThat(names("zed")).isEmpty();
        var row = search("ruiz").body().get("content").get(0);
        assertThat(row.propertyNames()).containsExactlyInAnyOrder("id", "name", "email");
    }

    @Test
    @DisplayName("FR-71 at most 10, by name, and no way to the rest")
    void should_capAtTen() throws Exception {
        for (int i = 11; i >= 0; i--) {
            accounts.customer("kim%02d@example.org".formatted(i), "Kim %02d".formatted(i), true);
        }

        assertThat(names("kim")).hasSize(10).startsWith("Kim 00", "Kim 01").endsWith("Kim 09");
        assertThat(search("kim").body().propertyNames()).containsExactly("content");
    }

    @ParameterizedTest(name = "[{0}]")
    @ValueSource(strings = {"", "ru", "  ru  ", "   ", "\u00a0ru\u00a0"})
    @DisplayName("AC-24.3 fewer than 3 characters, spaces around not counted: 400 min-length on q, no result")
    void should_needThreeCharacters(String q) throws Exception {
        var answer = search(q);

        assertThat(answer.status()).isEqualTo(400);
        var error = answer.body().get("errors").get(0);
        assertThat(error.get("field").asString()).isEqualTo("q");
        assertThat(error.get("code").asString()).isEqualTo("min-length");
    }

    @Test
    @DisplayName("AC-24.3 100 characters are taken and 101 refused; control characters and no q are refused")
    void should_keepTheBounds() throws Exception {
        assertThat(search("a".repeat(100)).status()).isEqualTo(200);
        assertThat(search("a".repeat(101)).status()).isEqualTo(400);
        assertThat(search("ru\u0000iz").status()).isEqualTo(400);
        assertThat(mvc.perform(get("/api/v1/staff/customers")
                                .with(TestPrincipals.signedInAt(mira, Role.TEACHER, clock.instant())))
                        .andReturn()
                        .getResponse()
                        .getStatus())
                .isEqualTo(400);
    }

    @Test
    @DisplayName("FR-90 the wildcards of LIKE and its escape are ordinary text")
    void should_takeWildcardsAsText() throws Exception {
        assertThat(names("%%%")).isEmpty();
        assertThat(names("___")).isEmpty();
        assertThat(names("a_a")).isEmpty();
        assertThat(names("A%z")).isEmpty();
        assertThat(names("\\\\\\")).isEmpty();
        accounts.customer("per_cent@example.com", "100% Lee\\Ray", true);
        assertThat(names("100%")).containsExactly("100% Lee\\Ray");
        assertThat(names("r_c")).containsExactly("100% Lee\\Ray");
        assertThat(names("e\\R")).containsExactly("100% Lee\\Ray");
        assertThat(names("' or 1=1 --")).isEmpty();
    }

    @Test
    @DisplayName("FR-71 the query is served by the two partial trigram indexes")
    void should_useTheTrigramIndexes() throws Exception {
        tx.executeWithoutResult(status -> jdbc.sql("""
                        insert into accounts (id, role, status, name, email, password_hash, adult_confirmed_at,
                                              email_confirmed_at)
                        select gen_random_uuid(), 'CUSTOMER', 'ACTIVE', 'Customer ' || md5(i::text),
                               md5('e' || i) || '@example.com', '{bcrypt}!fixture', now(), now()
                        from generate_series(1, 20000) i""").update());
        // As autovacuum leaves the table: statistics, and no rows waiting beside the GIN indexes.
        try (var connection = dataSource.getConnection();
                var statement = connection.createStatement()) {
            connection.setAutoCommit(true);
            statement.execute("vacuum analyze accounts");
        }

        var plan = tx.execute(status -> String.join(
                "\n",
                jdbc.sql("explain " + CustomerSearch.QUERY)
                        .param("pattern", "%ruiz%")
                        .param("limit", CustomerSearch.LIMIT)
                        .query(String.class)
                        .list()));

        System.out.println("CUSTOMER SEARCH PLAN\n" + plan);
        assertThat(plan).contains("ix_accounts_customer_name_trgm", "ix_accounts_customer_email_trgm");
    }
}
