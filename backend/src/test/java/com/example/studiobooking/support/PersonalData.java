package com.example.studiobooking.support;

import java.util.Locale;
import java.util.Set;
import java.util.TreeSet;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Where a value is stored: every column of every table of the schema, whatever its type, as text. Nothing is listed
 * here, so a table or column added later is searched too.
 */
public record PersonalData(JdbcClient jdbc, TransactionTemplate tx) {

    /** The {@code table.column} names whose value holds this text, ignoring case. */
    public Set<String> columnsHolding(String value) {
        return tx.execute(status -> {
            var tables = jdbc.sql("""
                            select table_name from information_schema.tables
                            where table_schema = 'public' and table_type = 'BASE TABLE'""").query(String.class).list();
            var found = new TreeSet<String>();
            for (var table : tables) {
                found.addAll(jdbc.sql("select distinct '" + table + ".' || cell.key from \"" + table
                                + "\" t, jsonb_each_text(to_jsonb(t)) cell"
                                + " where position(:value in lower(cell.value)) > 0")
                        .param("value", value.toLowerCase(Locale.ROOT))
                        .query(String.class)
                        .list());
            }
            return found;
        });
    }
}
