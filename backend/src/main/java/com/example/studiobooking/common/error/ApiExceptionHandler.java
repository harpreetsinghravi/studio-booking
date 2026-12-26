package com.example.studiobooking.common.error;

import com.example.studiobooking.common.security.CurrentActor;
import com.example.studiobooking.common.security.SecurityLog;
import com.example.studiobooking.common.web.CorrelationIdFilter;
import java.sql.SQLException;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.hibernate.exception.ConstraintViolationException;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.MessageSourceResolvable;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.web.csrf.CsrfException;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

/**
 * Maps every error to an RFC 9457 problem with a stable {@code type}, a user-safe {@code detail}, the request's
 * {@code correlationId} and, for validation failures, {@code errors[]}. Stack traces are logged, never returned.
 * Spring Security's entry point and access-denied handler delegate here (see ProblemSecurityHandlers).
 */
@RestControllerAdvice
@EnableConfigurationProperties(ProblemProperties.class)
public class ApiExceptionHandler extends ResponseEntityExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    private static final String BUSY_RETRY_AFTER_SECONDS = "2";

    private final ProblemProperties problems;

    public ApiExceptionHandler(ProblemProperties problems) {
        this.problems = problems;
    }

    @ExceptionHandler(ProblemException.class)
    ResponseEntity<ProblemDetail> handleProblem(ProblemException ex) {
        var problem = problem(ex.status(), ex.type(), ex.getMessage());
        if (ex instanceof RequestValidationException validation) {
            problem.setProperty("errors", validation.errors());
        }
        ex.extensions().forEach(problem::setProperty);
        var response = ResponseEntity.status(ex.status());
        if (ex.retryAfterSeconds() != null) {
            response.header(HttpHeaders.RETRY_AFTER, String.valueOf(ex.retryAfterSeconds()));
        }
        return response.body(problem);
    }

    @ExceptionHandler(SessionEndedException.class)
    ResponseEntity<ProblemDetail> handleSessionEnded() {
        return respond(HttpStatus.UNAUTHORIZED, "session-ended", "You were signed out. Sign in again to continue.");
    }

    @ExceptionHandler(BadCredentialsException.class)
    ResponseEntity<ProblemDetail> handleBadCredentials() {
        return respond(HttpStatus.UNAUTHORIZED, "invalid-credentials", "Email or password is incorrect.");
    }

    @ExceptionHandler(AuthenticationException.class)
    ResponseEntity<ProblemDetail> handleUnauthenticated() {
        return respond(HttpStatus.UNAUTHORIZED, "unauthenticated", "Sign in to continue.");
    }

    @ExceptionHandler(CsrfException.class)
    ResponseEntity<ProblemDetail> handleCsrf() {
        SecurityLog.refusedRequest("csrf", accountId());
        return respond(
                HttpStatus.FORBIDDEN,
                "csrf-token",
                "Your session security token is missing or expired. Reload the page.");
    }

    @ExceptionHandler(AccessDeniedException.class)
    ResponseEntity<ProblemDetail> handleAccessDenied() {
        SecurityLog.denied("access", accountId());
        return respond(HttpStatus.FORBIDDEN, "forbidden", "You don’t have permission to do this.");
    }

    @ExceptionHandler(ObjectOptimisticLockingFailureException.class)
    ResponseEntity<ProblemDetail> handleOptimisticLock() {
        return handleProblem(new PreconditionFailedException());
    }

    /**
     * Another request held a row for longer than {@code lock_timeout} (or PostgreSQL broke a deadlock): the
     * transaction is rolled back, so nothing was saved. Not rerun here (ADR-001 §3): three waits would hold the
     * request for 9 s.
     */
    @ExceptionHandler(PessimisticLockingFailureException.class)
    ResponseEntity<ProblemDetail> handleBusy() {
        log.warn("Gave up waiting for a locked record: 503 busy");
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .header(HttpHeaders.RETRY_AFTER, BUSY_RETRY_AFTER_SECONDS)
                .body(problem(
                        HttpStatus.SERVICE_UNAVAILABLE,
                        "busy",
                        "We’re busy just now and nothing was saved. Try again in a few seconds."));
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<ProblemDetail> handleIntegrity(DataIntegrityViolationException ex) {
        // Never the database's message: it quotes the row's values (NFR-16).
        String sqlState = null;
        String constraint = null;
        for (Throwable cause = ex.getCause(); cause != null; cause = cause.getCause()) {
            if (cause instanceof ConstraintViolationException violation) {
                constraint = violation.getConstraintName();
            }
            if (cause instanceof SQLException sql) {
                sqlState = sql.getSQLState();
            }
        }
        log.warn("Data integrity violation: sqlState={} constraint={}", sqlState, constraint);
        // The last line of defence behind the booking rules (data-model.md): the same answers the rules give.
        if ("uq_bookings_class_customer_confirmed".equals(constraint)) {
            return respond(HttpStatus.CONFLICT, "already-booked", "You’re already booked for this class.");
        }
        if ("uq_waitlist_entries_class_customer_waiting".equals(constraint)) {
            return respond(HttpStatus.CONFLICT, "already-waiting", "You’re already on the waitlist for this class.");
        }
        if ("ck_classes_confirmed_within_capacity".equals(constraint)) {
            return respond(HttpStatus.CONFLICT, "class-full", "This class has just filled up.");
        }
        return respond(HttpStatus.CONFLICT, "conflict", "This change conflicts with existing data.");
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<ProblemDetail> handleTypeMismatch(MethodArgumentTypeMismatchException ex) {
        var problem = problem(HttpStatus.BAD_REQUEST, "validation", "Check the highlighted fields.");
        problem.setProperty(
                "errors", List.of(new FieldErrorItem(ex.getName(), "Enter a valid value.", "type-mismatch")));
        return ResponseEntity.badRequest().body(problem);
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<ProblemDetail> handleUnexpected(Exception ex) {
        log.error("Unhandled exception", ex);
        return respond(
                HttpStatus.INTERNAL_SERVER_ERROR,
                "internal-error",
                "Something went wrong on our side. Try again, and quote the reference if it keeps happening.");
    }

    @Override
    protected @Nullable ResponseEntity<Object> handleMethodArgumentNotValid(
            MethodArgumentNotValidException ex, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        var errors = ex.getBindingResult().getFieldErrors().stream()
                .map(ApiExceptionHandler::toItem)
                .toList();
        return validationProblem(errors);
    }

    @Override
    protected @Nullable ResponseEntity<Object> handleHandlerMethodValidationException(
            HandlerMethodValidationException ex, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        var errors = ex.getParameterValidationResults().stream()
                .flatMap(result -> result.getResolvableErrors().stream()
                        .map(error -> new FieldErrorItem(
                                fieldName(result.getMethodParameter().getParameterName(), error),
                                Objects.requireNonNullElse(error.getDefaultMessage(), "Enter a valid value."),
                                ErrorCodes.of(error))))
                .toList();
        return validationProblem(errors);
    }

    /** Adds type and correlationId to Spring MVC's built-in problems (400 unreadable body, 405, 415...). */
    @Override
    protected ResponseEntity<Object> handleExceptionInternal(
            Exception ex, @Nullable Object body, HttpHeaders headers, HttpStatusCode statusCode, WebRequest request) {
        if (body instanceof ProblemDetail problem) {
            problem.setProperty("correlationId", MDC.get(CorrelationIdFilter.MDC_KEY));
            if (statusCode.value() == 400) {
                problem.setType(problems.type("bad-request"));
                problem.setDetail("The request couldn’t be read. Check its format.");
            }
        }
        return super.handleExceptionInternal(ex, body, headers, statusCode, request);
    }

    /** The signed-in account, for the security log. Ids only (NFR-16). */
    private static @Nullable UUID accountId() {
        var actor = CurrentActor.id();
        return CurrentActor.SYSTEM.equals(actor) ? null : actor;
    }

    private ResponseEntity<Object> validationProblem(List<FieldErrorItem> errors) {
        var problem = problem(HttpStatus.BAD_REQUEST, "validation", "Check the highlighted fields.");
        problem.setProperty("errors", errors);
        return ResponseEntity.badRequest().body(problem);
    }

    private ResponseEntity<ProblemDetail> respond(HttpStatus status, String type, String detail) {
        return ResponseEntity.status(status).body(problem(status, type, detail));
    }

    private ProblemDetail problem(HttpStatusCode status, String type, String detail) {
        var problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setType(problems.type(type));
        problem.setProperty("correlationId", MDC.get(CorrelationIdFilter.MDC_KEY));
        return problem;
    }

    private static FieldErrorItem toItem(FieldError error) {
        return new FieldErrorItem(
                error.getField(),
                Objects.requireNonNullElse(error.getDefaultMessage(), "Enter a valid value."),
                ErrorCodes.of(error));
    }

    private static String fieldName(@Nullable String parameterName, MessageSourceResolvable error) {
        if (error instanceof FieldError fieldError) {
            return fieldError.getField();
        }
        return Objects.requireNonNullElse(parameterName, "request");
    }
}
