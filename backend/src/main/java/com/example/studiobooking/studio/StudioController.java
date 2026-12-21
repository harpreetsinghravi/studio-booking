package com.example.studiobooking.studio;

import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Contract tag "public": studio identity for the public footer and contact lines. No sign-in needed. */
@RestController
@RequestMapping("/api/v1/studio")
@Tag(name = "public")
class StudioController {

    private final StudioInfo studio;

    StudioController(StudioInfo studio) {
        this.studio = studio;
    }

    @GetMapping
    StudioInfo getStudio() {
        return studio;
    }
}
