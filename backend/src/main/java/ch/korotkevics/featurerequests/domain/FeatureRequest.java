package ch.korotkevics.featurerequests.domain;

import jakarta.persistence.*;
import java.time.LocalDateTime;
import java.util.Locale;
import java.util.UUID;

@Entity
@Table(name = "feature_request", indexes = {
    @Index(name = "idx_feature_request_status", columnList = "status")
})
public class FeatureRequest {

    public enum Status {
        OPEN,
        IN_PROGRESS,
        COMPLETED,
        HUMAN_VERIFIED,
        /** Rework branch: a COMPLETED or HUMAN_VERIFIED request sent back with a human comment. */
        REOPENED,
        /** An IN_PROGRESS request that exceeded the configured timeoutMinutes. */
        TIMED_OUT
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Version
    @Column(nullable = false)
    private Long version = 0L;

    /** Immutable, unique random UUID assigned at creation (never changes). */
    @Column(name = "uuid", updatable = false, unique = true)
    private UUID uuid;

    /** Project/app tag, e.g. "my-app". Defaults to "default" when omitted. */
    @Column(nullable = false, length = 100)
    private String project = "default";

    /** Breadcrumb location, e.g. "Overview / P&L Chart". Prefilled by long-press capture, editable. */
    @Column(nullable = false, length = 500)
    private String feature;

    /** Markdown description of the requested change. */
    @Column(columnDefinition = "TEXT")
    private String description;

    /**
     * Read-only completion note written by the LLM agent when it moves the
     * request to COMPLETED (see advance feedback). Shown in the UI, never
     * edited by humans. Re-completing after a reopen replaces it.
     */
    @Column(columnDefinition = "TEXT")
    private String completionFeedback;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Status status = Status.OPEN;

    /** Side flag: work is paused. Orthogonal to the linear status flow. */
    @Column(nullable = false)
    private boolean onHold = false;

    /**
     * Manual ordering, 1-based from top of the list. Assigned on create (appended
     * at the bottom) and rewritten 1..n on every reorder/delete. Null only for
     * rows predating the column — listed last.
     */
    @Column
    private Integer priority;

    /** Whether this feature request can be worked on in parallel with other jobs. */
    @Column(nullable = false, columnDefinition = "boolean not null default true")
    private boolean parallelizable = true;

    /** When true, advancing from IN_PROGRESS skips Staged (COMPLETED) and goes straight to HUMAN_VERIFIED. */
    @Column(nullable = false, columnDefinition = "boolean not null default false")
    private boolean straightToCompleted = false;

    /** Automatically tracked: true once this request has reached COMPLETED at least once. */
    @Column(nullable = false, columnDefinition = "boolean not null default false")
    private boolean everCompleted = false;

    /** Automatically tracked: number of times a human reopened this request. */
    @Column(nullable = false, columnDefinition = "integer not null default 0")
    private int reopenCount = 0;

    /** Whether the latest reopen opted out of counting toward a reopen penalty. */
    @Column(nullable = false, columnDefinition = "boolean not null default false")
    private boolean lastReopenNoPenalty = false;

    @Column(nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(nullable = false)
    private LocalDateTime updatedAt;

    /** Timestamp of the latest completion (updated if reopened and redone). */
    @Column
    private LocalDateTime completedAt;

    /** When the request last entered IN_PROGRESS; unaffected by priority renumbering. */
    @Column
    private LocalDateTime startedAt;

    @PrePersist
    void onCreate() {
        if (uuid == null) {
            uuid = UUID.randomUUID();
        }
        project = normalizeProject(project);
        LocalDateTime now = LocalDateTime.now();
        createdAt = now;
        updatedAt = now;
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = LocalDateTime.now();
    }

    public FeatureRequest() {
    }

    public FeatureRequest(String feature, String description) {
        this.uuid = UUID.randomUUID();
        this.feature = feature;
        this.description = description;
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public UUID getUuid() {
        return uuid;
    }

    public static String normalizeProject(String project) {
        if (project == null || project.isBlank()) {
            return "default";
        }
        return project.trim().toLowerCase(Locale.ROOT);
    }

    public String getProject() {
        return project;
    }

    public void setProject(String project) {
        this.project = normalizeProject(project);
    }

    public String getFeature() {
        return feature;
    }

    public void setFeature(String feature) {
        this.feature = feature;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public String getCompletionFeedback() {
        return completionFeedback;
    }

    public void setCompletionFeedback(String completionFeedback) {
        this.completionFeedback = completionFeedback;
    }

    public Status getStatus() {
        return status;
    }

    public void setStatus(Status status) {
        this.status = status;
    }

    public Integer getPriority() {
        return priority;
    }

    public void setPriority(Integer priority) {
        this.priority = priority;
    }

    public boolean isOnHold() {
        return onHold;
    }

    public void setOnHold(boolean onHold) {
        this.onHold = onHold;
    }

    public boolean isParallelizable() {
        return parallelizable;
    }

    public void setParallelizable(boolean parallelizable) {
        this.parallelizable = parallelizable;
    }

    public boolean isStraightToCompleted() {
        return straightToCompleted;
    }

    public void setStraightToCompleted(boolean straightToCompleted) {
        this.straightToCompleted = straightToCompleted;
    }

    public boolean isEverCompleted() {
        return everCompleted;
    }

    public void setEverCompleted(boolean everCompleted) {
        this.everCompleted = everCompleted;
    }

    public int getReopenCount() {
        return reopenCount;
    }

    public void setReopenCount(int reopenCount) {
        this.reopenCount = reopenCount;
    }

    public boolean isLastReopenNoPenalty() {
        return lastReopenNoPenalty;
    }

    public void setLastReopenNoPenalty(boolean lastReopenNoPenalty) {
        this.lastReopenNoPenalty = lastReopenNoPenalty;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public LocalDateTime getUpdatedAt() {
        return updatedAt;
    }

    public LocalDateTime getCompletedAt() {
        return completedAt;
    }

    public void setCompletedAt(LocalDateTime completedAt) {
        this.completedAt = completedAt;
    }

    public LocalDateTime getStartedAt() {
        return startedAt;
    }

    public void setStartedAt(LocalDateTime startedAt) {
        this.startedAt = startedAt;
    }
}
