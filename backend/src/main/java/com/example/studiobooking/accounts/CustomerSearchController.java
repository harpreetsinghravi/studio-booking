package com.example.studiobooking.accounts;

import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Contract operation searchCustomers, tag "staff". */
@RestController
@RequestMapping("/api/v1/staff")
@Tag(name = "staff")
class CustomerSearchController {

    private final CustomerSearch search;

    CustomerSearchController(CustomerSearch search) {
        this.search = search;
    }

    @GetMapping("/customers")
    CustomerSearchResult searchCustomers(
            @RequestParam @Parameter(schema = @Schema(type = "string", minLength = 3, maxLength = 100)) String q) {
        return search.search(q);
    }
}
