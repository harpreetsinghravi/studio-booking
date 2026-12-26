package com.example.studiobooking.classes;

import com.example.studiobooking.common.error.FieldErrors;
import com.example.studiobooking.common.web.ETags;
import com.example.studiobooking.common.web.PageBounds;
import com.example.studiobooking.common.web.PageResponse;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.BindingResult;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

/** Contract tag "staff": back office for teachers and admins. Method names are the contract operationIds. */
@RestController
@RequestMapping("/api/v1/staff")
@Tag(name = "staff")
class StaffClassController {

    private final ClassManagementService management;

    StaffClassController(ClassManagementService management) {
        this.management = management;
    }

    @GetMapping("/teachers")
    TeacherList listTeachers() {
        return management.teachers();
    }

    @GetMapping("/classes")
    PageResponse<StaffClassListItem> listStaffClasses(
            @RequestParam ClassPeriod period,
            @RequestParam(required = false) @Nullable UUID teacherId,
            @RequestParam(defaultValue = "0") @Min(value = 0, message = "Page must be 0 or more") int page,
            @RequestParam(defaultValue = "20")
                    @Min(value = 1, message = "Size must be between 1 and 100")
                    @Max(value = 100, message = "Size must be between 1 and 100")
                    int size) {
        PageBounds.requireReachable(page, size);
        return management.list(period, teacherId, page, size);
    }

    @PostMapping("/classes")
    @ResponseStatus(HttpStatus.CREATED)
    ResponseEntity<StaffClass> createClass(@Valid @RequestBody ClassInput input, BindingResult errors) {
        var created = management.create(input, FieldErrors.of(errors));
        var location = ServletUriComponentsBuilder.fromCurrentRequestUri()
                .path("/{id}")
                .buildAndExpand(created.id())
                .toUri();
        return ResponseEntity.created(location)
                .eTag(ETags.of(created.version()))
                .body(created);
    }

    @GetMapping("/classes/{classId}")
    ResponseEntity<StaffClass> getStaffClass(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String classId) {
        return withETag(management.get(ClassIds.parse(classId)));
    }

    @PutMapping("/classes/{classId}")
    ResponseEntity<StaffClass> updateClass(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String classId,
            @Parameter(required = true) @RequestHeader(name = HttpHeaders.IF_MATCH, required = false) @Nullable
                    String ifMatch,
            @Valid @RequestBody ClassInput input,
            BindingResult errors) {
        UUID id = ClassIds.parse(classId);
        return withETag(management.update(id, ETags.requireVersion(ifMatch), input, FieldErrors.of(errors)));
    }

    @DeleteMapping("/classes/{classId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteClass(@PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String classId) {
        management.delete(ClassIds.parse(classId));
    }

    @PostMapping("/classes/{classId}/cancel")
    CancelClassResponse cancelClass(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String classId) {
        return management.cancel(ClassIds.parse(classId));
    }

    private static ResponseEntity<StaffClass> withETag(StaffClass found) {
        return ResponseEntity.ok().eTag(ETags.of(found.version())).body(found);
    }
}
