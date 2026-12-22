package com.example.studiobooking.studio;

import java.util.List;

/** Contract schema Studio: shown in the public footer and used in email sender and footer lines. */
public record StudioInfo(String name, List<String> addressLines, String phone, String email, String timeZone) {

    public StudioInfo {
        addressLines = List.copyOf(addressLines);
    }
}
