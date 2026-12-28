package com.example.studiobooking.privacy;

import com.example.studiobooking.common.security.AppUserPrincipal;
import com.example.studiobooking.common.time.StudioTime;
import com.example.studiobooking.common.web.OwnAccountHeader;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.web.authentication.logout.CookieClearingLogoutHandler;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.web.csrf.CsrfLogoutHandler;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Contract tag "me": download own data and close own account. */
@RestController
@RequestMapping("/api/v1/me")
@Tag(name = "me")
class MyDataController {

    private final OwnData data;
    private final StudioTime studioTime;
    private final CsrfLogoutHandler csrfLogout;

    MyDataController(OwnData data, StudioTime studioTime, CsrfTokenRepository csrfTokenRepository) {
        this.data = data;
        this.studioTime = studioTime;
        this.csrfLogout = new CsrfLogoutHandler(csrfTokenRepository);
    }

    /** The file name holds the date at the studio and nothing about the person. */
    @GetMapping("/data-export")
    ResponseEntity<MyDataExport> downloadMyData() {
        var export = data.export();
        var date = studioTime.date(export.exportedAt());
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header(
                        "Content-Disposition",
                        ContentDisposition.attachment()
                                .filename("studio-booking-my-data-" + date + ".json")
                                .build()
                                .toString())
                .body(export);
    }

    /** Once closed, this browser's session and cookies go; the account's other sessions end at their next request. */
    @PostMapping("/closure")
    @Parameter(
            name = OwnAccountHeader.NAME,
            in = ParameterIn.HEADER,
            required = true,
            description = OwnAccountHeader.DESCRIPTION,
            schema = @Schema(type = "string", format = "uuid"))
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void closeMyAccount(
            @Valid @RequestBody CloseAccountRequest body,
            @AuthenticationPrincipal AppUserPrincipal principal,
            @Parameter(hidden = true) Authentication authentication,
            HttpServletRequest request,
            HttpServletResponse response) {
        data.close(principal, body.password(), request.getRemoteAddr());
        new SecurityContextLogoutHandler().logout(request, response, authentication);
        csrfLogout.logout(request, response, authentication);
        new CookieClearingLogoutHandler("SESSION").logout(request, response, authentication);
    }
}
