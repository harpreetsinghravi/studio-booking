package com.example.studiobooking.booking;

import com.example.studiobooking.common.web.OwnAccountHeader;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

/** Contract tag "me": the customer's own waitlist places. Method names are the contract operationIds. */
@RestController
@RequestMapping("/api/v1/me/waitlist-entries")
@Tag(name = "me")
class MyWaitlistController {

    private final Waitlist waitlist;

    MyWaitlistController(Waitlist waitlist) {
        this.waitlist = waitlist;
    }

    @PostMapping
    @Parameter(
            name = OwnAccountHeader.NAME,
            in = ParameterIn.HEADER,
            required = true,
            description = OwnAccountHeader.DESCRIPTION,
            schema = @Schema(type = "string", format = "uuid"))
    @ResponseStatus(HttpStatus.CREATED)
    ResponseEntity<MyWaitlistEntry> joinWaitlist(@Valid @RequestBody JoinWaitlistRequest request) {
        var created = waitlist.join(Objects.requireNonNull(request.classId()));
        var location = ServletUriComponentsBuilder.fromCurrentRequestUri()
                .path("/{id}")
                .buildAndExpand(created.id())
                .toUri();
        return ResponseEntity.created(location).body(created);
    }

    @GetMapping("/{entryId}")
    MyWaitlistEntry getMyWaitlistEntry(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String entryId) {
        return waitlist.one(WaitlistEntryIds.parse(entryId));
    }

    @PostMapping("/{entryId}/leave")
    @Parameter(
            name = OwnAccountHeader.NAME,
            in = ParameterIn.HEADER,
            required = true,
            description = OwnAccountHeader.DESCRIPTION,
            schema = @Schema(type = "string", format = "uuid"))
    MyWaitlistEntry leaveWaitlist(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String entryId) {
        return waitlist.leave(WaitlistEntryIds.parse(entryId));
    }
}
