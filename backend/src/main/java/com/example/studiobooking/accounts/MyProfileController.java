package com.example.studiobooking.accounts;

import com.example.studiobooking.common.web.ETags;
import com.example.studiobooking.common.web.OwnAccountHeader;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Contract tag "me": the customer's own details. */
@RestController
@RequestMapping("/api/v1/me")
@Tag(name = "me")
class MyProfileController {

    private final CustomerProfiles profiles;

    MyProfileController(CustomerProfiles profiles) {
        this.profiles = profiles;
    }

    @GetMapping("/profile")
    ResponseEntity<MyProfile> getMyProfile() {
        return withETag(profiles.own());
    }

    @PutMapping("/profile")
    @Parameter(
            name = OwnAccountHeader.NAME,
            in = ParameterIn.HEADER,
            required = true,
            description = OwnAccountHeader.DESCRIPTION,
            schema = @Schema(type = "string", format = "uuid"))
    ResponseEntity<MyProfile> updateMyProfile(
            @Parameter(required = true) @RequestHeader(name = HttpHeaders.IF_MATCH, required = false) @Nullable
                    String ifMatch,
            @Valid @RequestBody UpdateMyProfileRequest request) {
        return withETag(profiles.correct(ETags.requireVersion(ifMatch), request.name(), request.phone()));
    }

    private static ResponseEntity<MyProfile> withETag(MyProfile profile) {
        return ResponseEntity.ok().eTag(ETags.of(profile.version())).body(profile);
    }
}
