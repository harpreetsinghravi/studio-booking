package com.example.studiobooking.users;

import com.example.studiobooking.common.mapping.MapStructConfig;
import com.example.studiobooking.users.dto.UserResponse;
import com.example.studiobooking.users.dto.UserSummaryResponse;
import java.util.List;
import java.util.Set;
import org.mapstruct.Mapper;

/** Entity → DTO, called inside the service transaction (roles are lazy). Roles are returned sorted. */
@Mapper(config = MapStructConfig.class)
interface UserMapper {

    UserResponse toResponse(User user);

    UserSummaryResponse toSummary(User user);

    default List<Role> sortedRoles(Set<Role> roles) {
        return roles.stream().sorted().toList();
    }
}
