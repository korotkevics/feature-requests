package ch.korotkevics.featurerequests.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.util.Locale;
import java.util.Set;

@Entity
@Table(name = "feature_request_settings")
public class FeatureRequestSettings {

    public static final String DEFAULT_SUB_TAB = "active";
    public static final Set<String> VALID_SUB_TABS = Set.of("active", "staged", "completed");

    @Id
    private Long id = 1L;

    @Column(nullable = false, columnDefinition = "integer not null default 1")
    private int allowedParallelization = 1;

    @Column(nullable = false, columnDefinition = "integer not null default 180")
    private int timeoutMinutes = 180;

    @Column(nullable = false, columnDefinition = "boolean not null default false")
    private boolean reopenToBottom = false;

    @Column(nullable = false, columnDefinition = "varchar(16) not null default 'active'")
    private String lastSubTab = DEFAULT_SUB_TAB;

    public FeatureRequestSettings() {
    }

    public FeatureRequestSettings(int allowedParallelization) {
        this(allowedParallelization, 180, false);
    }

    public FeatureRequestSettings(int allowedParallelization, int timeoutMinutes) {
        this(allowedParallelization, timeoutMinutes, false);
    }

    public FeatureRequestSettings(int allowedParallelization, int timeoutMinutes, boolean reopenToBottom) {
        this.id = 1L;
        this.allowedParallelization = Math.max(1, allowedParallelization);
        this.timeoutMinutes = Math.max(1, timeoutMinutes);
        this.reopenToBottom = reopenToBottom;
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public int getAllowedParallelization() {
        return allowedParallelization;
    }

    public void setAllowedParallelization(int allowedParallelization) {
        this.allowedParallelization = Math.max(1, allowedParallelization);
    }

    public int getTimeoutMinutes() {
        return timeoutMinutes;
    }

    public void setTimeoutMinutes(int timeoutMinutes) {
        this.timeoutMinutes = Math.max(1, timeoutMinutes);
    }

    public boolean isReopenToBottom() {
        return reopenToBottom;
    }

    public void setReopenToBottom(boolean reopenToBottom) {
        this.reopenToBottom = reopenToBottom;
    }

    public String getLastSubTab() {
        return normalizeSubTab(lastSubTab);
    }

    public void setLastSubTab(String lastSubTab) {
        this.lastSubTab = normalizeSubTab(lastSubTab);
    }

    public static boolean isValidSubTab(String subTab) {
        if (subTab == null) {
            return false;
        }
        return VALID_SUB_TABS.contains(subTab.trim().toLowerCase(Locale.ROOT));
    }

    public static String normalizeSubTab(String subTab) {
        if (subTab == null) {
            return DEFAULT_SUB_TAB;
        }
        String normalized = subTab.trim().toLowerCase(Locale.ROOT);
        return VALID_SUB_TABS.contains(normalized) ? normalized : DEFAULT_SUB_TAB;
    }
}
