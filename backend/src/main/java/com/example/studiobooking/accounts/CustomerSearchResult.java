package com.example.studiobooking.accounts;

import java.util.List;

/** Contract schema CustomerSearchResult: at most 10, never paged (FR-90). */
public record CustomerSearchResult(List<CustomerMatch> content) {}
