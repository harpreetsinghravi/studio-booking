package com.example.studiobooking.classes;

import java.time.Instant;
import java.util.Collection;
import java.util.Set;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

interface ClassRepository extends JpaRepository<StudioClass, UUID> {

    /** Scheduled and Cancelled classes that start later than now (RULE-15), served by ix_classes_start_at. */
    @Query(value = """
            select new com.example.studiobooking.classes.ScheduleRow(c.id, c.title, c.startAt, c.durationMinutes,
                    c.teacherId, c.capacity, c.confirmedCount, c.status, c.waitlistClosedAt,
                    c.priceUsd)
            from StudioClass c
            where c.startAt > :now
            order by c.startAt, c.id""", countQuery = "select count(c) from StudioClass c where c.startAt > :now")
    Page<ScheduleRow> upcoming(@Param("now") Instant now, Pageable page);

    /** Staff list, not started yet, soonest first (FR-57), of one teacher if named, served by ix_classes_start_at. */
    @Query(value = """
            select new com.example.studiobooking.classes.StaffClassRow(c.id, c.title, c.startAt, c.durationMinutes,
                    c.teacherId, c.capacity, c.confirmedCount, c.waitingCount, c.priceUsd, c.status)
            from StudioClass c
            where c.startAt > :now and (:teacherId is null or c.teacherId = :teacherId)
            order by c.startAt, c.id""", countQuery = """
            select count(c) from StudioClass c
            where c.startAt > :now and (:teacherId is null or c.teacherId = :teacherId)""")
    Page<StaffClassRow> staffUpcoming(
            @Param("now") Instant now, @Param("teacherId") @Nullable UUID teacherId, Pageable page);

    /** Staff list, started from {@code from} up to now, latest first (FR-57), served by ix_classes_start_at. */
    @Query(value = """
            select new com.example.studiobooking.classes.StaffClassRow(c.id, c.title, c.startAt, c.durationMinutes,
                    c.teacherId, c.capacity, c.confirmedCount, c.waitingCount, c.priceUsd, c.status)
            from StudioClass c
            where c.startAt >= :from and c.startAt <= :now and (:teacherId is null or c.teacherId = :teacherId)
            order by c.startAt desc, c.id desc""", countQuery = """
            select count(c) from StudioClass c
            where c.startAt >= :from and c.startAt <= :now and (:teacherId is null or c.teacherId = :teacherId)""")
    Page<StaffClassRow> staffRecent(
            @Param("from") Instant from,
            @Param("now") Instant now,
            @Param("teacherId") @Nullable UUID teacherId,
            Pageable page);

    /** FR-78, served by ix_classes_teacher_id_start_at. */
    long countByTeacherIdAndStatusAndStartAtAfter(UUID teacherId, ClassStatus status, Instant now);

    @Query("select c.id from StudioClass c where c.id in :ids and c.startAt > :at")
    Set<UUID> idsStartingAfter(@Param("ids") Collection<UUID> ids, @Param("at") Instant at);
}
