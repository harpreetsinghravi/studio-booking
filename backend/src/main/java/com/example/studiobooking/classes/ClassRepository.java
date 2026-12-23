package com.example.studiobooking.classes;

import java.time.Instant;
import java.util.UUID;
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

    /** FR-78, served by ix_classes_teacher_id_start_at. */
    long countByTeacherIdAndStatusAndStartAtAfter(UUID teacherId, ClassStatus status, Instant now);
}
