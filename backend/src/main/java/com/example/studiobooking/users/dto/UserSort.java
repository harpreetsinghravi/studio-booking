package com.example.studiobooking.users.dto;

import java.util.Arrays;
import java.util.Optional;
import org.springframework.data.domain.Sort;

/** Allow-listed sort options (contract enum). The id tie-breaker keeps paging stable. */
public enum UserSort {
    DISPLAY_NAME_ASC(UserSort.P_DISPLAY_NAME_ASC, Sort.by("displayName").ascending()),
    DISPLAY_NAME_DESC(UserSort.P_DISPLAY_NAME_DESC, Sort.by("displayName").descending()),
    EMAIL_ASC(UserSort.P_EMAIL_ASC, Sort.by("email").ascending()),
    EMAIL_DESC(UserSort.P_EMAIL_DESC, Sort.by("email").descending()),
    CREATED_AT_DESC(UserSort.P_CREATED_AT_DESC, Sort.by("createdAt").descending()),
    CREATED_AT_ASC(UserSort.P_CREATED_AT_ASC, Sort.by("createdAt").ascending());

    // Query values, also used by the controller's OpenAPI annotation (one source of truth for the allow-list).
    public static final String P_DISPLAY_NAME_ASC = "displayName,asc";
    public static final String P_DISPLAY_NAME_DESC = "displayName,desc";
    public static final String P_EMAIL_ASC = "email,asc";
    public static final String P_EMAIL_DESC = "email,desc";
    public static final String P_CREATED_AT_DESC = "createdAt,desc";
    public static final String P_CREATED_AT_ASC = "createdAt,asc";

    private final String param;
    private final Sort sort;

    UserSort(String param, Sort sort) {
        this.param = param;
        this.sort = sort.and(Sort.by("id"));
    }

    public Sort sort() {
        return sort;
    }

    public static Optional<UserSort> fromParam(String param) {
        return Arrays.stream(values()).filter(s -> s.param.equals(param)).findFirst();
    }
}
