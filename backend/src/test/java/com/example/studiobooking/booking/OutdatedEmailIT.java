package com.example.studiobooking.booking;

import static com.example.studiobooking.support.TestClasses.studioTime;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.when;

import com.example.studiobooking.accounts.Role;
import com.example.studiobooking.support.IntegrationTest;
import com.example.studiobooking.support.MutableClock;
import com.example.studiobooking.support.Outbox;
import com.example.studiobooking.support.TestAccounts;
import com.example.studiobooking.support.TestClasses;
import jakarta.mail.Message;
import jakarta.mail.internet.InternetAddress;
import jakarta.mail.internet.MimeMessage;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.ApplicationContext;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * An email that is no longer true does not go out late (FR-53): it stays in the outbox as SKIPPED. "Pinch pots" starts
 * Tue 12 Jan 2027 18:30, one seat, Cara booked, Ana waiting.
 */
@IntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class OutdatedEmailIT {

    @MockitoBean
    JavaMailSender mailSender;

    @Autowired
    ApplicationContext context;

    @Autowired
    MockMvc mvc;

    @Autowired
    TestAccounts accounts;

    @Autowired
    TestClasses classes;

    @Autowired
    Outbox outbox;

    @Autowired
    MutableClock clock;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    TransactionTemplate tx;

    @Autowired
    WaitlistClosure job;

    /** "address subject-heading" of everything the mail server took. */
    private final List<String> delivered = new ArrayList<>();

    private boolean down;
    private Runnable duringNextSend = () -> {};

    private BookingFixture app;
    private UUID mira;
    private UUID ana;
    private UUID ben;
    private UUID cara;
    private UUID pots;
    private String carasSeat;

    @BeforeEach
    void aFullClassWithOneWaiting() {
        accounts.reset();
        tx.executeWithoutResult(status -> classes.clear());
        app = new BookingFixture(mvc, clock, jdbc, tx);
        app.now("2027-01-04T09:00");
        when(mailSender.createMimeMessage()).thenAnswer(call -> new JavaMailSenderImpl().createMimeMessage());
        doAnswer(call -> {
                    var during = duringNextSend;
                    duringNextSend = () -> {};
                    during.run();
                    if (down) {
                        throw new MailSendException("down");
                    }
                    MimeMessage message = call.getArgument(0);
                    var to = (InternetAddress) message.getRecipients(Message.RecipientType.TO)[0];
                    delivered.add(to.getAddress() + " " + message.getSubject().split(":")[0]);
                    return null;
                })
                .when(mailSender)
                .send(any(MimeMessage.class));
        mira = accounts.active("mira@example.com", "Mira Chen", Role.TEACHER);
        ana = accounts.customer("ana@example.com", "Ana Ruiz", true);
        ben = accounts.customer("ben@example.com", "Ben Okafor", true);
        cara = accounts.customer("cara@example.com", "Cara Li", true);
        pots = classes.scheduled(mira, "Pinch pots", "2027-01-12T18:30", 1);
        carasSeat = app.book(cara, pots).json().get("id").asString();
        app.join(ana, pots);
    }

    @Test
    @DisplayName("FR-51 cancelled class: the retried 'Booking confirmed' and 'You have a seat' are not sent")
    void should_dropSeatEmailsOfACancelledClass(CapturedOutput output) {
        down = true;
        send();
        app.cancel(cara, carasSeat);
        send();
        app.cancelClass(mira, pots);
        serverBack();

        assertThat(delivered)
                .containsExactlyInAnyOrder("cara@example.com Booking cancelled", "ana@example.com Class cancelled");
        assertThat(row("cara@example.com", "BOOKING_CONFIRMED")).isEqualTo("SKIPPED 1 BookingCancelled finished");
        assertThat(row("ana@example.com", "SEAT_PROMOTED")).isEqualTo("SKIPPED 1 ClassCancelled finished");
        assertThat(output.getOut())
                .contains("template=SEAT_PROMOTED reason=ClassCancelled")
                .doesNotContain("email-failed", "ana@example.com", "Ana Ruiz");
    }

    @ParameterizedTest
    @ValueSource(strings = {"customer", "staff"})
    @DisplayName("FR-49 a seat cancelled before 'You have a seat' went out: only 'Booking cancelled' is sent")
    void should_dropTheEmailOfACancelledSeat(String by) {
        // Somebody else's seat in another class: its email has to survive.
        app.book(ben, classes.scheduled(mira, "Glazing", "2027-01-20T10:00", 1));
        app.cancel(cara, carasSeat);
        var anasSeat = tx.execute(status -> jdbc.sql("select id from bookings where customer_id = :id")
                .param("id", ana)
                .query(UUID.class)
                .single());

        var answer = by.equals("staff") ? app.cancelFor(mira, anasSeat) : app.cancel(ana, anasSeat);
        send();

        assertThat(answer.status()).isEqualTo(200);
        assertThat(delivered)
                .containsExactlyInAnyOrder(
                        "ben@example.com Booking confirmed",
                        "cara@example.com Booking cancelled",
                        "ana@example.com Booking cancelled");
        assertThat(row("cara@example.com", "BOOKING_CONFIRMED")).isEqualTo("SKIPPED 0 BookingCancelled finished");
        assertThat(row("ana@example.com", "SEAT_PROMOTED")).isEqualTo("SKIPPED 0 BookingCancelled finished");
    }

    @Test
    @DisplayName("FR-50 'No seat came free' still goes out when the class is then cancelled: it is all they hear")
    void should_stillSendNoSeatOfACancelledClass() {
        app.now("2027-01-12T16:35");
        job.closeDue();
        app.cancelClass(mira, pots);
        send();

        assertThat(delivered)
                .contains("ana@example.com No seat came free")
                .doesNotContain("ana@example.com Class cancelled");
    }

    @Test
    @DisplayName("FR-50 who books after the closure is not then told that no seat came free; others still are")
    void should_dropNoSeatOfWhoBookedSince() {
        app.join(ben, pots);
        app.now("2027-01-12T16:35");
        job.closeDue();
        app.cancelFor(mira, carasSeat);
        assertThat(app.book(ana, pots).status()).isEqualTo(201);

        send();

        assertThat(row("ana@example.com", "WAITLIST_CLOSED")).isEqualTo("SKIPPED 0 BookedSince finished");
        assertThat(row("ben@example.com", "WAITLIST_CLOSED")).startsWith("SENT ");
        assertThat(delivered).contains("ana@example.com Booking confirmed");
    }

    @Test
    @DisplayName("FR-49 who books again is not then told of the earlier cancellation; others still are")
    void should_dropTheCancellationOfWhoBookedAgain() {
        var glazing = classes.scheduled(mira, "Glazing", "2027-01-20T10:00", 2);
        var bens = app.book(ben, glazing).json().get("id").asString();
        var anas = app.book(ana, glazing).json().get("id").asString();
        app.cancel(ana, anas);
        app.cancel(ben, bens);
        // Her cancellation in another class still holds.
        var slips = classes.scheduled(mira, "Slips", "2027-01-21T10:00", 1);
        app.cancel(ana, app.book(ana, slips).json().get("id").asString());
        assertThat(app.book(ana, glazing).status()).isEqualTo(201);

        send();

        assertThat(delivered)
                .containsOnlyOnce("ana@example.com Booking cancelled")
                .contains("ben@example.com Booking cancelled");
    }

    @Test
    @DisplayName("FR-49 a seat got back from the waitlist overtakes the unsent 'Booking cancelled' too")
    void should_dropTheCancellationOfWhoWasPromotedSince() {
        var glazing = classes.scheduled(mira, "Glazing", "2027-01-20T10:00", 1);
        var anas = app.book(ana, glazing).json().get("id").asString();
        app.cancel(ana, anas);
        var bens = app.book(ben, glazing).json().get("id").asString();
        app.join(ana, glazing);
        app.cancel(ben, bens);

        send();

        assertThat(row("ana@example.com", "BOOKING_CANCELLED")).isEqualTo("SKIPPED 0 BookedSince finished");
        assertThat(delivered).contains("ana@example.com You have a seat", "ben@example.com Booking cancelled");
    }

    @ParameterizedTest
    @CsvSource({"-1, SENT", "0, SKIPPED", "1, SKIPPED"})
    @DisplayName("FR-50 'No seat came free' is not sent from the moment the class starts")
    void should_dropNoSeatOfAStartedClass(int secondsAfterStart, String status) {
        app.now("2027-01-12T16:35");
        job.closeDue();
        clock.set(studioTime("2027-01-12T18:30").toInstant().plusSeconds(secondsAfterStart));

        send();

        assertThat(row("ana@example.com", "WAITLIST_CLOSED")).startsWith(status + " ");
        assertThat(delivered.contains("ana@example.com No seat came free")).isEqualTo(status.equals("SENT"));
    }

    @Test
    @DisplayName("FR-51 'Class cancelled' goes out however late")
    void should_alwaysSendClassCancelled() {
        app.cancelClass(mira, pots);
        app.now("2027-01-13T09:00");

        send();

        assertThat(delivered)
                .containsExactlyInAnyOrder("cara@example.com Class cancelled", "ana@example.com Class cancelled");
    }

    @Test
    @DisplayName("ADR-005 a row the sender had already claimed when the class was cancelled is not sent")
    void should_dropARowClaimedBeforeTheCancellation() {
        app.now("2027-01-04T09:01");
        app.book(ben, classes.scheduled(mira, "Glazing", "2027-01-20T10:00", 1));
        // While the first of the claimed rows (Cara's) is being sent, the class of the next one is cancelled.
        var glazing = tx.execute(status -> jdbc.sql("select id from classes where title = 'Glazing'")
                .query(UUID.class)
                .single());
        duringNextSend = () -> app.cancelClass(mira, glazing);

        send();

        assertThat(delivered).containsExactly("cara@example.com Booking confirmed");
        assertThat(row("ben@example.com", "BOOKING_CONFIRMED")).isEqualTo("SKIPPED 1 ClassCancelled finished");
    }

    @Test
    @DisplayName("NFR-08 cancelled while its last attempt is failing: SKIPPED, not counted as a failure")
    void should_notFailARowSkippedWhileSending(CapturedOutput output) {
        tx.executeWithoutResult(
                status -> jdbc.sql("update email_outbox set attempts = 6").update());
        down = true;
        duringNextSend = () -> app.cancelClass(mira, pots);

        send();

        assertThat(row("cara@example.com", "BOOKING_CONFIRMED")).isEqualTo("SKIPPED 7 ClassCancelled finished");
        assertThat(output.getOut()).doesNotContain("email-failed", "email-retry");
    }

    @Test
    @DisplayName("ADR-005 cancelled while it is being sent: it went out, so it is SENT")
    void should_recordWhatWentOut() {
        duringNextSend = () -> app.cancelClass(mira, pots);

        send();

        assertThat(row("cara@example.com", "BOOKING_CONFIRMED")).startsWith("SENT 1 ");
    }

    private void send() {
        ReflectionTestUtils.invokeMethod(context.getBean("emailSender"), "sendDue");
    }

    /** The server answers again and every retry has come due. */
    private void serverBack() {
        down = false;
        clock.advance(Duration.ofMinutes(10));
        send();
    }

    private String row(String email, String template) {
        return outbox.rowsTo(email).stream()
                .filter(mail -> mail.get("template").equals(template))
                .map(mail -> mail.get("status") + " " + mail.get("attempts") + " " + mail.get("last_error") + " "
                        + (mail.get("finished_at") == null ? "open" : "finished"))
                .findFirst()
                .orElseThrow();
    }
}
