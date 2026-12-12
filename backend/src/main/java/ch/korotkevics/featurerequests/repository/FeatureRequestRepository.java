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

    Page<FeatureRequest> findByProjectAndStatusIn(String project, Collection<Status> statuses, Pageable pageable);

    List<FeatureRequest> findByStatusIn(Collection<Status> statuses, org.springframework.data.domain.Sort sort);

    List<FeatureRequest> findByProjectAndStatusIn(String project, Collection<Status> statuses, org.springframework.data.domain.Sort sort);

    /** Active rows in display order: priority 1..n, legacy nulls last, then FIFO by createdAt. */
    @Query("SELECT r FROM FeatureRequest r WHERE r.status IN :statuses "
            + "ORDER BY r.priority ASC NULLS LAST, r.createdAt ASC")
    List<FeatureRequest> findOrdered(@Param("statuses") Collection<Status> statuses);

    @Query("SELECT r FROM FeatureRequest r WHERE r.project = :project AND r.status IN :statuses "
            + "ORDER BY r.priority ASC NULLS LAST, r.createdAt ASC")
    List<FeatureRequest> findOrderedByProject(@Param("project") String project, @Param("statuses") Collection<Status> statuses);

    @Query("SELECT COALESCE(MAX(r.priority), 0) FROM FeatureRequest r WHERE r.status IN :statuses")
    int maxPriority(@Param("statuses") Collection<Status> statuses);

    @Query("SELECT COALESCE(MAX(r.priority), 0) FROM FeatureRequest r WHERE r.project = :project AND r.status IN :statuses")
    int maxPriorityByProject(@Param("project") String project, @Param("statuses") Collection<Status> statuses);

    /** Distinct statuses present in the table (global, not page-local) for filter dropdowns. */
    @Query("SELECT DISTINCT r.status FROM FeatureRequest r")
    List<Status> findDistinctStatuses();

    /** Distinct project tags present globally (for project filter dropdowns). */
    @Query("SELECT DISTINCT r.project FROM FeatureRequest r ORDER BY r.project ASC")
    List<String> findDistinctProjects();

    @Query("SELECT r.id FROM FeatureRequest r WHERE r.uuid IS NULL")
    List<Long> findIdsWithoutUuid();

    @Modifying
    @Query("UPDATE FeatureRequest r SET r.uuid = :uuid WHERE r.id = :id AND r.uuid IS NULL")
    int backfillUuid(@Param("id") Long id, @Param("uuid") UUID uuid);
}
