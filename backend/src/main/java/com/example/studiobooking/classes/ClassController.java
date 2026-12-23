package com.example.studiobooking.classes;

import com.example.studiobooking.common.error.RequestValidationException;
import com.example.studiobooking.common.web.PageResponse;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Contract tag "public": the schedule and class details, without sign-in. */
@RestController
@RequestMapping("/api/v1/classes")
@Tag(name = "public")
class ClassController {

    private final ClassCatalogue catalogue;

    ClassController(ClassCatalogue catalogue) {
        this.catalogue = catalogue;
    }

    @GetMapping
    PageResponse<ClassSummary> listSchedule(
            @RequestParam(defaultValue = "0") @Min(value = 0, message = "Page must be 0 or more") int page,
            @RequestParam(defaultValue = "20")
                    @Min(value = 1, message = "Size must be between 1 and 100")
                    @Max(value = 100, message = "Size must be between 1 and 100")
                    int size) {
        // The database offset is a 32-bit number; a larger one would be a server error.
        if ((long) page * size > Integer.MAX_VALUE) {
            throw new RequestValidationException("page", "range", "There is no such page");
        }
        return catalogue.schedule(page, size);
    }

    /**
     * The id arrives as text: an address that isn't a UUID is a class that does not exist (AC-10.3), not a bad
     * request, and the contract lists no 400 here.
     */
    @GetMapping("/{classId}")
    ClassDetails getClassDetails(
            @PathVariable @Parameter(schema = @Schema(type = "string", format = "uuid")) String classId) {
        return catalogue.details(parse(classId));
    }

    private static UUID parse(String classId) {
        try {
            return UUID.fromString(classId);
        } catch (IllegalArgumentException e) {
            throw ClassCatalogue.notFound();
        }
    }
}
