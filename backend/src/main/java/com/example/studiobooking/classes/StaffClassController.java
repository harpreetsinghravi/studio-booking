package com.example.studiobooking.classes;

import com.example.studiobooking.common.error.FieldErrors;
import com.example.studiobooking.common.web.ETags;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.BindingResult;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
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
}
