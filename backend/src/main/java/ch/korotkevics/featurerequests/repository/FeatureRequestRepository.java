package ch.korotkevics.featurerequests.repository;

import ch.korotkevics.featurerequests.domain.FeatureRequest;
import ch.korotkevics.featurerequests.domain.FeatureRequest.Status;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

@Repository
public interface FeatureRequestRepository extends JpaRepository<FeatureRequest, Long> {
    List<FeatureRequest> findAllByOrderByUpdatedAtDesc();

    Page<FeatureRequest> findByStatusIn(Collection<Status> statuses, Pageable pageable);

    @Query("SELECT r FROM FeatureRequest r WHERE LOWER(r.project) = LOWER(:project) AND r.status IN :statuses")
    Page<FeatureRequest> findByProjectAndStatusIn(@Param("project") String project, @Param("statuses") Collection<Status> statuses, Pageable pageable);

    List<FeatureRequest> findByStatusIn(Collection<Status> statuses, org.springframework.data.domain.Sort sort);

    @Query("SELECT r FROM FeatureRequest r WHERE LOWER(r.project) = LOWER(:project) AND r.status IN :statuses")
    List<FeatureRequest> findByProjectAndStatusIn(@Param("project") String project, @Param("statuses") Collection<Status> statuses, org.springframework.data.domain.Sort sort);

    /** Active rows in display order: priority 1..n, legacy nulls last, then FIFO by createdAt. */
    @Query("SELECT r FROM FeatureRequest r WHERE r.status IN :statuses "
            + "ORDER BY r.priority ASC NULLS LAST, r.createdAt ASC")
    List<FeatureRequest> findOrdered(@Param("statuses") Collection<Status> statuses);

    @Query("SELECT r FROM FeatureRequest r WHERE LOWER(r.project) = LOWER(:project) AND r.status IN :statuses "
            + "ORDER BY r.priority ASC NULLS LAST, r.createdAt ASC")
    List<FeatureRequest> findOrderedByProject(@Param("project") String project, @Param("statuses") Collection<Status> statuses);

    @Query("SELECT COALESCE(MAX(r.priority), 0) FROM FeatureRequest r WHERE r.status IN :statuses")
    int maxPriority(@Param("statuses") Collection<Status> statuses);

    @Query("SELECT COALESCE(MAX(r.priority), 0) FROM FeatureRequest r WHERE LOWER(r.project) = LOWER(:project) AND r.status IN :statuses")
    int maxPriorityByProject(@Param("project") String project, @Param("statuses") Collection<Status> statuses);

    /** Distinct statuses present in the table (global, not page-local) for filter dropdowns. */
    @Query("SELECT DISTINCT r.status FROM FeatureRequest r")
    List<Status> findDistinctStatuses();

    /** Distinct project tags present globally (for project filter dropdowns). */
    @Query("SELECT DISTINCT LOWER(r.project) FROM FeatureRequest r ORDER BY LOWER(r.project) ASC")
    List<String> findDistinctProjects();

    @Query("SELECT r.id FROM FeatureRequest r WHERE r.uuid IS NULL")
    List<Long> findIdsWithoutUuid();

    @Modifying
    @Query("UPDATE FeatureRequest r SET r.uuid = :uuid WHERE r.id = :id AND r.uuid IS NULL")
    int backfillUuid(@Param("id") Long id, @Param("uuid") UUID uuid);

    @Query("SELECT new ch.korotkevics.featurerequests.repository.AccuracyRow("
            + "r.id, r.status, r.everCompleted, r.reopenCount, r.createdAt, r.updatedAt, r.completedAt) "
            + "FROM FeatureRequest r "
            + "WHERE (r.everCompleted = true OR r.status IN :trackedStatuses OR r.reopenCount > 0)")
    List<AccuracyRow> findAccuracyRows(@Param("trackedStatuses") Collection<Status> trackedStatuses);

    @Query("SELECT new ch.korotkevics.featurerequests.repository.AccuracyRow("
            + "r.id, r.status, r.everCompleted, r.reopenCount, r.createdAt, r.updatedAt, r.completedAt) "
            + "FROM FeatureRequest r "
            + "WHERE LOWER(r.project) = LOWER(:project) "
            + "AND (r.everCompleted = true OR r.status IN :trackedStatuses OR r.reopenCount > 0)")
    List<AccuracyRow> findAccuracyRowsByProject(@Param("project") String project,
                                                @Param("trackedStatuses") Collection<Status> trackedStatuses);
}
