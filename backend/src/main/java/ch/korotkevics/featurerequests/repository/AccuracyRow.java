package ch.korotkevics.featurerequests.repository;

import ch.korotkevics.featurerequests.domain.FeatureRequest.Status;

import java.time.LocalDateTime;

/** Lightweight projection for accuracy computation, excluding TEXT blobs (description, completionFeedback). */
public record AccuracyRow(
        Long id,
        Status status,
        boolean everCompleted,
        int reopenCount,
        LocalDateTime createdAt,
        LocalDateTime updatedAt,
        LocalDateTime completedAt
) {
}
