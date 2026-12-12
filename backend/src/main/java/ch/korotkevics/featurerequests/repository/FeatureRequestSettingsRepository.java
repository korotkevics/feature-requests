package ch.korotkevics.featurerequests.repository;

import ch.korotkevics.featurerequests.domain.FeatureRequestSettings;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface FeatureRequestSettingsRepository extends JpaRepository<FeatureRequestSettings, Long> {
}
