package com.example.studiobooking.common;

import static org.assertj.core.api.Assertions.assertThat;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.ApiSession;
import com.example.studiobooking.support.HttpIntegrationTest;
import com.example.studiobooking.support.TestAccounts;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.test.web.servlet.client.RestTestClient;

/** OWASP A09: refused access and changes to staff accounts are in the security log, with ids and nothing else. */
@HttpIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class SecurityLogIT {

    private static final String STAFF = "/api/v1/admin/staff-accounts";

    @Autowired
    RestTestClient client;

    @Autowired
    TestAccounts accounts;

    @Test
    @DisplayName("an invitation, a role change, a deactivation, a refused role and a missing CSRF token are logged")
    void should_logStaffChangesAndRefusals(CapturedOutput output) {
        accounts.reset();
        var adminEmail = TestAccounts.uniqueEmail("olu.adeyemi");
        var admin = accounts.active(adminEmail, "Olu Adeyemi", Role.ADMIN);
        var teacherEmail = TestAccounts.uniqueEmail("mira.chen");
        var teacher = accounts.active(teacherEmail, "Mira Chen", Role.TEACHER);
        var olu = new ApiSession(client);
        olu.login(adminEmail, TestAccounts.PASSWORD);
        var mira = new ApiSession(client);
        mira.login(teacherEmail, TestAccounts.PASSWORD);
        var invitedEmail = TestAccounts.uniqueEmail("jo.park");

        assertThat(mira.get(STAFF + "?q=zyxdenied").status()).isEqualTo(403);
        assertThat(new ApiSession(client)
                        .post("/api/v1/auth/logout?q=zyxforged", null)
                        .status())
                .isEqualTo(403);
        var invited = olu.post(STAFF, Map.of("name", "Jo Park", "email", invitedEmail, "role", "TEACHER"));
        assertThat(invited.status()).isEqualTo(201);
        var account = STAFF + "/" + teacher;
        var etag = olu.get(account).headers().getFirst("ETag");
        assertThat(olu.exchange("PUT", account + "/role", Map.of("role", "ADMIN"), Map.of("If-Match", etag))
                        .status())
                .isEqualTo(200);
        assertThat(olu.exchange("POST", account + "/deactivate", null).status()).isEqualTo(200);

        var lines = output.getOut()
                .lines()
                .filter(line -> line.contains("event="))
                .filter(line -> !line.contains("event=sign-in"))
                .map(line -> line.substring(line.indexOf("event=")))
                .toList();
        var invitedId = invited.json().get("id").asString();
        assertThat(lines)
                .containsExactly(
                        "event=access outcome=denied account=" + teacher,
                        "event=csrf outcome=refused account=none",
                        "event=staff-invited outcome=success actor=" + admin + " account=" + invitedId,
                        "event=staff-role-changed outcome=success actor=" + admin + " account=" + teacher,
                        "event=staff-deactivated outcome=success actor=" + admin + " account=" + teacher);
        assertThat(output.getOut())
                .doesNotContain("zyx", adminEmail, teacherEmail, invitedEmail, "Olu Adeyemi", "Jo Park");
    }
}
