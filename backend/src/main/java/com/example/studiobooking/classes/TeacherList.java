package com.example.studiobooking.classes;

import com.example.studiobooking.accounts.dto.TeacherView;
import java.util.List;

/** Contract schema TeacherList. */
public record TeacherList(List<TeacherView> content) {

    public TeacherList {
        content = List.copyOf(content);
    }
}
