package com.example.studiobooking.accounts;

import com.example.studiobooking.common.error.RequestValidationException;
import com.example.studiobooking.common.validation.UnicodeSpaces;
import java.text.Normalizer;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * How staff find a customer to book (FR-71, FR-90): at least 3 characters of name or email, Active customers only, at
 * most 10, and no way to page on. The term is personal data: it is not logged and no message repeats it.
 */
@Service
@PreAuthorize("hasRole('STAFF')")
public class CustomerSearch {

    static final int MIN_CHARACTERS = 3;
    static final int MAX_CHARACTERS = 100;
    static final int LIMIT = 10;
    /** U+0027, and U+2019 and U+2018, which phones type for it. */
    private static final Pattern APOSTROPHES = Pattern.compile("['\\u2019\\u2018]");

    /**
     * Role and status are literals so that the partial trigram indexes (ix_accounts_customer_name_trgm and
     * ix_accounts_customer_email_trgm) can serve the two {@code like}s. Addresses are stored in lower case. The
     * matches are found first, then ordered: with the order in the same step PostgreSQL walks every customer by name
     * (ix_accounts_role_status_name) hoping to meet 10 matches soon, which for a rare term means reading them all.
     *
     * <p>The three apostrophes are one ({@link #APOSTROPHES}). In {@code loose} each stands for any one character, so
     * the indexes on the stored text still serve it; {@code exact} then holds both sides to an apostrophe there.
     */
    static final String QUERY = """
            with matches as materialized (
                select id, name, email from accounts
                where role = 'CUSTOMER' and status = 'ACTIVE'
                  and ((lower(name) like lower(:loose)
                          and translate(lower(name), U&'\\2019\\2018', '''''') like lower(:exact))
                    or (email like lower(:loose)
                          and translate(email, U&'\\2019\\2018', '''''') like lower(:exact))))
            select id, name, email from matches
            order by name, id
            limit :limit""";

    private final JdbcClient jdbc;

    CustomerSearch(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public CustomerSearchResult search(String q) {
        var exact = "%" + APOSTROPHES.matcher(literally(term(q))).replaceAll("'") + "%";
        return new CustomerSearchResult(jdbc.sql(QUERY)
                .param("loose", exact.replace('\'', '_'))
                .param("exact", exact)
                .param("limit", LIMIT)
                .query((row, index) -> new CustomerMatch(
                        row.getObject("id", java.util.UUID.class), row.getString("name"), row.getString("email")))
                .list());
    }

    /** Spaces around it don't count, so that "ru " is still two characters. */
    private static String term(String q) {
        if (q.codePointCount(0, q.length()) > MAX_CHARACTERS) {
            throw new RequestValidationException("q", "max-length", "Use at most 100 characters");
        }
        // Composed, as names are typed: some keyboards and pasted text send a letter and its accent apart.
        var term = Normalizer.normalize(UnicodeSpaces.trim(q), Normalizer.Form.NFC);
        // PostgreSQL takes no NUL in text; no name or address holds any control character.
        if (term.chars().anyMatch(Character::isISOControl)) {
            throw new RequestValidationException("q", "pattern", "Type letters of a name or email");
        }
        if (term.codePointCount(0, term.length()) < MIN_CHARACTERS) {
            throw new RequestValidationException("q", "min-length", "Type at least 3 characters");
        }
        return term;
    }

    /** The wildcards of LIKE, and its escape character, as ordinary text. */
    static String literally(String term) {
        return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
