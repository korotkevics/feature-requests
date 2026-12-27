package ch.korotkevics.featurerequests.repository;

import ch.korotkevics.featurerequests.domain.FeatureRequest;
import ch.korotkevics.featurerequests.domain.FeatureRequest.Status;
import ch.korotkevics.featurerequests.service.FeatureRequestService;
import jakarta.persistence.EntityManager;
import org.flywaydb.core.api.ResourceProvider;
import org.flywaydb.core.api.resource.LoadableResource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.flyway.FlywayConfigurationCustomizer;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.test.context.TestPropertySource;

import java.io.IOException;
import java.io.InputStreamReader;
import java.io.Reader;
import java.io.StringReader;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

@DataJpaTest
@Import(FeatureRequestRepositoryTest.H2FlywayConfig.class)
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:fr_repo_test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=validate",
        "spring.flyway.enabled=true",
        "spring.flyway.locations=classpath:db/migration"
})
class FeatureRequestRepositoryTest {

    @TestConfiguration
    static class H2FlywayConfig {
        @Bean
        FlywayConfigurationCustomizer h2CompatibleBaselineCustomizer() {
            return configuration -> {
                PathMatchingResourcePatternResolver resolver = new PathMatchingResourcePatternResolver();
                configuration.resourceProvider(new ResourceProvider() {
                    @Override
                    public LoadableResource getResource(String name) {
                        String path = name.startsWith("db/migration/") ? name : "db/migration/" + name;
                        Resource r = resolver.getResource("classpath:" + path);
                        return r.exists() ? toLoadableResource(r, name.endsWith("V1__baseline.sql")) : null;
                    }

                    @Override
                    public Collection<LoadableResource> getResources(String prefix, String[] suffixes) {
                        try {
                            List<LoadableResource> out = new ArrayList<>();
                            java.util.Set<String> seen = new java.util.HashSet<>();
                            for (Resource r : resolver.getResources("classpath*:db/migration/*.sql")) {
                                String fname = r.getFilename();
                                if (fname != null && fname.startsWith(prefix) && seen.add(fname)) {
                                    out.add(toLoadableResource(r, fname.equals("V1__baseline.sql")));
                                }
                            }
                            return out;
                        } catch (IOException e) {
                            throw new UncheckedIOException(e);
                        }
                    }
                });
            };
        }

        private static LoadableResource toLoadableResource(Resource resource, boolean adaptV1ForH2) {
            return new LoadableResource() {
                @Override
                public Reader read() {
                    try (Reader reader = new InputStreamReader(resource.getInputStream(), StandardCharsets.UTF_8)) {
                        StringBuilder sb = new StringBuilder();
                        char[] buf = new char[2048];
                        int n;
                        while ((n = reader.read(buf)) >= 0) {
                            sb.append(buf, 0, n);
                        }
                        String sql = sb.toString();
                        if (adaptV1ForH2) {
                            sql = sql
                                    .replaceAll(
                                            "CHECK \\(\\(\\(status\\)::text = ANY \\(\\(ARRAY\\[[^]]+\\]\\)::text\\[\\]\\)\\)\\)",
                                            "CHECK (status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'HUMAN_VERIFIED', 'REOPENED', 'TIMED_OUT'))")
                                    .replace("    id bigint NOT NULL,", "    id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,")
                                    .replace("ALTER TABLE ONLY ", "ALTER TABLE ");
                            int altStart = sql.indexOf("ALTER TABLE public.feature_request ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY");
                            if (altStart >= 0) {
                                int altEnd = sql.indexOf(");", altStart);
                                if (altEnd >= 0) {
                                    sql = sql.substring(0, altStart) + sql.substring(altEnd + 2);
                                }
                            }
                        }
                        return new StringReader(sql);
                    } catch (IOException e) {
                        throw new UncheckedIOException(e);
                    }
                }

                @Override
                public String getAbsolutePath() {
                    return "db/migration/" + getFilename();
                }

                @Override
                public String getAbsolutePathOnDisk() {
                    return getAbsolutePath();
                }

                @Override
                public String getFilename() {
                    return resource.getFilename();
                }

                @Override
                public String getRelativePath() {
                    return getAbsolutePath();
                }
            };
        }
    }

    @Autowired
    private FeatureRequestRepository repository;

    @Autowired
    private EntityManager entityManager;

    private FeatureRequest build(String project, String feature, Status status, Integer priority) {
        FeatureRequest r = new FeatureRequest(feature, "desc");
        r.setProject(project);
        r.setStatus(status);
        r.setPriority(priority);
        return r;
    }

    @Test
    void findOrderedByProjectOrdersPrioritiesThenNullsLastAndMatchesCaseInsensitively() {
        FeatureRequest p2 = build("Alpha", "Second", Status.OPEN, 2);
        FeatureRequest p1 = build("alpha", "First", Status.REOPENED, 1);
        FeatureRequest pNull = build("ALPHA", "Null priority", Status.OPEN, null);
        FeatureRequest done = build("alpha", "Completed", Status.COMPLETED, 0);
        FeatureRequest otherProject = build("beta", "Other", Status.OPEN, 1);

        repository.saveAll(List.of(p2, p1, pNull, done, otherProject));
        entityManager.flush();
        entityManager.clear();

        List<FeatureRequest> ordered = repository.findOrderedByProject("ALPHA", FeatureRequestService.ACTIVE_STATUSES);
        assertEquals(3, ordered.size());
        assertEquals(List.of("First", "Second", "Null priority"),
                ordered.stream().map(FeatureRequest::getFeature).toList());
        assertTrue(ordered.stream().allMatch(r -> "alpha".equals(r.getProject())));
    }

    @Test
    void maxPriorityByProjectReturnsZeroWhenEmptyAndIgnoresNonActiveStatuses() {
        assertEquals(0, repository.maxPriorityByProject("alpha", FeatureRequestService.ACTIVE_STATUSES));

        FeatureRequest active1 = build("Alpha", "One", Status.OPEN, 1);
        FeatureRequest active3 = build("alpha", "Three", Status.IN_PROGRESS, 3);
        FeatureRequest completed9 = build("alpha", "Nine", Status.COMPLETED, 9);
        FeatureRequest beta5 = build("beta", "Five", Status.OPEN, 5);

        repository.saveAll(List.of(active1, active3, completed9, beta5));
        entityManager.flush();

        assertEquals(3, repository.maxPriorityByProject("ALPHA", FeatureRequestService.ACTIVE_STATUSES));
        assertEquals(5, repository.maxPriorityByProject("beta", FeatureRequestService.ACTIVE_STATUSES));
    }

    @Test
    void backfillUuidPopulatesRowsWithNullUuid() {
        LocalDateTime now = LocalDateTime.now();
        entityManager.createNativeQuery(
                        "INSERT INTO public.feature_request (created_at, updated_at, feature, on_hold, status, project, version, uuid) "
                                + "VALUES (:createdAt, :updatedAt, :feature, false, 'OPEN', 'default', 0, NULL)")
                .setParameter("createdAt", now)
                .setParameter("updatedAt", now)
                .setParameter("feature", "Legacy / No UUID")
                .executeUpdate();
        entityManager.flush();
        entityManager.clear();

        List<Long> missing = repository.findIdsWithoutUuid();
        assertEquals(1, missing.size());
        Long id = missing.get(0);

        UUID generated = UUID.randomUUID();
        int updated = repository.backfillUuid(id, generated);
        assertEquals(1, updated);

        entityManager.flush();
        entityManager.clear();

        assertTrue(repository.findIdsWithoutUuid().isEmpty());
        FeatureRequest reloaded = repository.findById(id).orElseThrow();
        assertEquals(generated, reloaded.getUuid());
    }

    @Test
    void findAccuracyRowsProjectsTrackedFieldsAndFiltersByProject() {
        FeatureRequest completedAlpha = build("Alpha", "Done", Status.COMPLETED, null);
        completedAlpha.setDescription("large-description-blob".repeat(50));
        completedAlpha.setCompletionFeedback("large-feedback-blob".repeat(50));
        completedAlpha.setEverCompleted(true);
        completedAlpha.setCompletedAt(LocalDateTime.of(2026, 11, 13, 14, 0));

        FeatureRequest reopenedAlpha = build("alpha", "Reopened", Status.REOPENED, 1);
        reopenedAlpha.setEverCompleted(true);
        reopenedAlpha.setReopenCount(2);

        FeatureRequest openAlpha = build("alpha", "Untracked", Status.OPEN, 2);

        FeatureRequest verifiedBeta = build("beta", "Verified", Status.HUMAN_VERIFIED, null);
        verifiedBeta.setEverCompleted(true);

        List<FeatureRequest> saved = repository.saveAll(List.of(completedAlpha, reopenedAlpha, openAlpha, verifiedBeta));
        Long completedAlphaId = saved.get(0).getId();
        entityManager.flush();
        entityManager.clear();

        List<AccuracyRow> allTracked = repository.findAccuracyRows(FeatureRequestService.ACCURACY_TRACKED_STATUSES);
        assertEquals(3, allTracked.size());

        List<AccuracyRow> alphaTracked = repository.findAccuracyRowsByProject("ALPHA", FeatureRequestService.ACCURACY_TRACKED_STATUSES);
        assertEquals(2, alphaTracked.size());
        AccuracyRow projectedDone = alphaTracked.stream()
                .filter(r -> r.id().equals(completedAlphaId))
                .findFirst()
                .orElseThrow();
        assertEquals(Status.COMPLETED, projectedDone.status());
        assertTrue(projectedDone.everCompleted());
        assertEquals(0, projectedDone.reopenCount());
        assertEquals(LocalDateTime.of(2026, 11, 13, 14, 0), projectedDone.completedAt());
    }
}
