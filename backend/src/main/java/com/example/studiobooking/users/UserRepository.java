package com.example.studiobooking.users;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

interface UserRepository extends JpaRepository<User, UUID>, JpaSpecificationExecutor<User> {

    /** Emails are stored normalised (lower-case); pass a normalised value. */
    Optional<User> findByEmail(String email);

    boolean existsByEmail(String email);
}
