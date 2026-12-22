package com.example.studiobooking.accounts;

import com.example.studiobooking.accounts.dto.StaffAccountView;
import com.example.studiobooking.accounts.dto.StaffRole;
import com.example.studiobooking.accounts.dto.StaffStatus;
import com.example.studiobooking.common.mapping.MapStructConfig;
import org.mapstruct.Mapper;

/** Entity → DTO, called inside the service transaction. The entity never leaves the module. */
@Mapper(config = MapStructConfig.class)
interface StaffAccountMapper {

    StaffAccountView toView(Account account);

    default StaffRole role(Role role) {
        return StaffRole.of(role);
    }

    default StaffStatus status(AccountStatus status) {
        return StaffStatus.of(status);
    }
}
