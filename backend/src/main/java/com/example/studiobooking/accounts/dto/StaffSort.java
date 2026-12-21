package com.example.studiobooking.accounts.dto;

import java.util.Arrays;
import java.util.Optional;
import org.springframework.data.domain.Sort;

/** Allow-listed sort options for the staff list (contract enum). The id tie-breaker keeps paging stable. */
public enum StaffSort {
    NAME_ASC(StaffSort.P_NAME_ASC, Sort.by("name").ascending()),
    NAME_DESC(StaffSort.P_NAME_DESC, Sort.by("name").descending()),
    CREATED_AT_DESC(StaffSort.P_CREATED_AT_DESC, Sort.by("createdAt").descending()),
    CREATED_AT_ASC(StaffSort.P_CREATED_AT_ASC, Sort.by("createdAt").ascending());

    // Query values, also used by the controller's OpenAPI annotation (one source of truth for the allow-list).
    public static final String P_NAME_ASC = "name,asc";
    public static final String P_NAME_DESC = "name,desc";
    public static final String P_CREATED_AT_DESC = "createdAt,desc";
    public static final String P_CREATED_AT_ASC = "createdAt,asc";

    private final String param;
    private final Sort sort;

    StaffSort(String param, Sort sort) {
        this.param = param;
        this.sort = sort.and(Sort.by("id"));
    }

    public Sort sort() {
        return sort;
    }

    public static Optional<StaffSort> fromParam(String param) {
        return Arrays.stream(values()).filter(s -> s.param.equals(param)).findFirst();
    }
}
