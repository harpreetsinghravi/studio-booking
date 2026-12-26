package com.example.studiobooking.notifications;

import com.example.studiobooking.common.jobs.JobRunRecorder;
import com.example.studiobooking.studio.StudioInfo;
import jakarta.mail.MessagingException;
import java.io.UnsupportedEncodingException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * The {@code email-sender} job (ADR-002, ADR-005 §2): claims due outbox rows, sends each over SMTP and records the
 * result. A failed send is retried after 1 min, 5 min, 30 min, 2 h, 6 h and 15 h (6 retries over about 23.6 h,
 * NFR-08); after the 7th attempt the row is FAILED and its id is logged. Delivery is at least once. A row that stopped
 * being true is SKIPPED: by the command that made it so ({@link Notifications#skipPending}), or here when time did. Logs carry the
 * outbox id and template only, never an address or an exception message (NFR-16).
 */
@Component
class EmailSender {

    static final String JOB = "email-sender";
    static final int BATCH = 20;
    static final Duration CLAIM = Duration.ofMinutes(5);
    static final List<Duration> BACKOFF = List.of(
            Duration.ofMinutes(1),
            Duration.ofMinutes(5),
            Duration.ofMinutes(30),
            Duration.ofHours(2),
            Duration.ofHours(6),
            Duration.ofHours(15));
    /** The first attempt plus one per backoff step. */
    static final int MAX_ATTEMPTS = BACKOFF.size() + 1;

    private static final TypeReference<Map<String, String>> PAYLOAD = new TypeReference<>() {};

    private static final Logger log = LoggerFactory.getLogger(EmailSender.class);

    private final OutboxRepository outbox;
    private final EmailRenderer renderer;
    private final JavaMailSender mailSender;
    private final StudioInfo studio;
    private final JobRunRecorder jobRuns;
    private final JsonMapper json;
    private final Clock clock;
    private final AtomicBoolean running = new AtomicBoolean();

    EmailSender(
            OutboxRepository outbox,
            EmailRenderer renderer,
            JavaMailSender mailSender,
            StudioInfo studio,
            JobRunRecorder jobRuns,
            JsonMapper json,
            Clock clock) {
        this.outbox = outbox;
        this.renderer = renderer;
        this.mailSender = mailSender;
        this.studio = studio;
        this.jobRuns = jobRuns;
        this.json = json;
        this.clock = clock;
    }

    /** Every 15 s, from start-up: rows that became due while the app was down are picked up on the first run. */
    @Scheduled(fixedRateString = "PT15S", initialDelayString = "PT2S")
    void scheduledRun() {
        if (!running.compareAndSet(false, true)) {
            return;
        }
        try {
            sendDue();
        } catch (RuntimeException e) {
            // The database was unreachable or similar. The next run retries; claimed rows are re-claimed later.
            log.error("email-sender run failed error={}", e.getClass().getSimpleName());
            tryRecordFailure(e);
        } finally {
            running.set(false);
        }
    }

    /** One pass over the due rows. Returns how many were handled. Package-private for tests (fixed clock). */
    int sendDue() {
        var now = clock.instant();
        for (var row : outbox.failExhausted(now, MAX_ATTEMPTS)) {
            log.warn("email-failed outboxId={} template={} attempts={}", row.id(), row.template(), MAX_ATTEMPTS);
        }
        var claimed = outbox.claimDue(now, now.plus(CLAIM), BATCH, MAX_ATTEMPTS);
        if (claimed.isEmpty()) {
            return 0;
        }
        jobRuns.started(JOB);
        for (var row : claimed) {
            deliver(row);
        }
        jobRuns.succeeded(JOB);
        return claimed.size();
    }

    /** One row never stops the others: a failure to send or to record it stays with that row. */
    private void deliver(OutboxRepository.Claimed row) {
        try {
            // A command may have skipped or removed it while the rows claimed before it were being sent.
            if (!outbox.isPending(row.id())) {
                return;
            }
            try {
                var template = EmailTemplate.valueOf(row.template());
                var payload = json.readValue(row.payload(), PAYLOAD);
                if (outOfDate(template, payload)) {
                    outbox.markSkipped(row.id(), clock.instant(), "ClassStarted");
                    log.info("email-skipped outboxId={} template={} reason=ClassStarted", row.id(), row.template());
                    return;
                }
                send(row.recipient(), template, payload);
            } catch (MessagingException | UnsupportedEncodingException | RuntimeException e) {
                recordFailedSend(row, e.getClass().getSimpleName());
                return;
            }
            outbox.markSent(row.id(), clock.instant());
        } catch (RuntimeException e) {
            // The claim expires and the row is picked up again, or given up on after its last attempt.
            log.error(
                    "email-unrecorded outboxId={} template={} error={}",
                    row.id(),
                    row.template(),
                    e.getClass().getSimpleName());
        }
    }

    private void recordFailedSend(OutboxRepository.Claimed row, String error) {
        var now = clock.instant();
        if (row.attempt() >= MAX_ATTEMPTS) {
            if (outbox.markFailed(row.id(), now, error)) {
                log.warn("email-failed outboxId={} template={} attempts={}", row.id(), row.template(), row.attempt());
            }
        } else if (outbox.reschedule(row.id(), now, now.plus(BACKOFF.get(row.attempt() - 1)), error)) {
            log.info(
                    "email-retry outboxId={} template={} attempt={} error={}",
                    row.id(),
                    row.template(),
                    row.attempt(),
                    error);
        }
    }

    /** Once the class has started, "no seat came free" is no news to anybody (OI-L3). */
    private boolean outOfDate(EmailTemplate template, Map<String, String> payload) {
        return template == EmailTemplate.WAITLIST_CLOSED
                && !clock.instant().isBefore(Instant.parse(payload.getOrDefault("startAt", "")));
    }

    private void send(String recipient, EmailTemplate template, Map<String, String> payload)
            throws MessagingException, UnsupportedEncodingException {
        var rendered = renderer.render(template, payload);
        var message = mailSender.createMimeMessage();
        var helper = new MimeMessageHelper(message, true, "UTF-8");
        helper.setFrom(EmailRenderer.headerValue(studio.email()), EmailRenderer.headerValue(studio.name()));
        helper.setTo(recipient);
        helper.setSubject(rendered.subject());
        helper.setText(rendered.text(), rendered.html());
        mailSender.send(message);
    }

    private void tryRecordFailure(RuntimeException e) {
        try {
            jobRuns.failed(JOB, e.getClass().getSimpleName());
        } catch (RuntimeException ignored) {
            // Nothing more to do: the failure is already logged above.
        }
    }
}
