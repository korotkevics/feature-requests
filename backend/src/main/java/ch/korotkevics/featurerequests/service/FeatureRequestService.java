package ch.korotkevics.featurerequests.service;

import ch.korotkevics.featurerequests.domain.FeatureRequest;
import ch.korotkevics.featurerequests.domain.FeatureRequest.Status;
import ch.korotkevics.featurerequests.domain.FeatureRequestSettings;
import ch.korotkevics.featurerequests.repository.FeatureRequestRepository;
import ch.korotkevics.featurerequests.repository.FeatureRequestSettingsRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.UUID;

@Service
public class FeatureRequestService {

    /** STOMP topic every mutation is live-cast on so open UIs refresh instantly. */
    public static final String REQUESTS_TOPIC = "/topic/requests";
    public static final String LEGACY_REQUESTS_TOPIC = "/topic/maintenance/requests";

    private final FeatureRequestRepository repository;
    private final SimpMessagingTemplate messagingTemplate;
    private final FeatureRequestSettingsRepository settingsRepository;

    public FeatureRequestService(FeatureRequestRepository repository, SimpMessagingTemplate messagingTemplate) {
        this(repository, messagingTemplate, null);
    }

    @Autowired
    public FeatureRequestService(FeatureRequestRepository repository,
                                 SimpMessagingTemplate messagingTemplate,
                                 FeatureRequestSettingsRepository settingsRepository) {
        this.repository = repository;
        this.messagingTemplate = messagingTemplate;
        this.settingsRepository = settingsRepository;
    }

    private void broadcast(Object payload) {
        messagingTemplate.convertAndSend(REQUESTS_TOPIC, payload);
        messagingTemplate.convertAndSend(LEGACY_REQUESTS_TOPIC, payload);
    }

    public static final List<Status> ACTIVE_STATUSES = List.of(
            Status.OPEN, Status.IN_PROGRESS, Status.REOPENED, Status.TIMED_OUT);
    public static final List<Status> STAGED_STATUSES = List.of(Status.COMPLETED);
    public static final List<Status> DONE_STATUSES = List.of(Status.HUMAN_VERIFIED);

    public List<FeatureRequest> listAll() {
        return listAll(null);
    }

    public List<FeatureRequest> listAll(String project) {
        List<FeatureRequest> all = repository.findAllByOrderByUpdatedAtDesc();
        return filterByProject(all, project);
    }

    /** Backfills a unique random UUID for any pre-existing rows (active or completed). */
    @EventListener(ApplicationReadyEvent.class)
    @Transactional
    public void backfillMissingUuids() {
        for (Long id : repository.findIdsWithoutUuid()) {
            repository.backfillUuid(id, UUID.randomUUID());
        }
    }

    public FeatureRequest getById(Long id) {
        return getOrThrow(id);
    }

    /**
     * Active work table: OPEN / IN_PROGRESS / REOPENED, priority 1..n first. Paged for the UI.
     * Paging is done in memory over the ordered query because Hibernate Criteria
     * queries do not support NULLS LAST ordering.
     * Optional per-column fuzzy filters (feature, description) and status filter
     * apply across ALL rows before paging, so search spans every page.
     */
    public Page<FeatureRequest> activePage(int page, int size) {
        return activePage(page, size, null, null, null);
    }

    public Page<FeatureRequest> activePage(int page, int size, String featureQuery, String descriptionQuery,
            String status) {
        return activePage(page, size, featureQuery, descriptionQuery, status, null);
    }

    public Page<FeatureRequest> activePage(int page, int size, String featureQuery, String descriptionQuery,
            String status, String project) {
        List<FeatureRequest> base = (project != null && !project.isBlank())
                ? repository.findOrderedByProject(project.trim(), ACTIVE_STATUSES)
                : repository.findOrdered(ACTIVE_STATUSES);
        List<FeatureRequest> ordered = filterRequests(base, featureQuery, descriptionQuery, null, status);
        int from = Math.min(Math.max(0, page) * size, ordered.size());
        int to = Math.min(from + size, ordered.size());
        return new org.springframework.data.domain.PageImpl<>(ordered.subList(from, to),
                PageRequest.of(Math.max(0, page), size), ordered.size());
    }

    /**
     * Staged table: COMPLETED (awaiting human verification), most recently updated first.
     */
    public Page<FeatureRequest> stagedPage(int page, int size) {
        return stagedPage(page, size, null, null, null, null);
    }

    public Page<FeatureRequest> stagedPage(int page, int size, String featureQuery, String descriptionQuery,
            String feedbackQuery, String status) {
        return stagedPage(page, size, featureQuery, descriptionQuery, feedbackQuery, status, null);
    }

    public Page<FeatureRequest> stagedPage(int page, int size, String featureQuery, String descriptionQuery,
            String feedbackQuery, String status, String project) {
        return pagedByStatuses(STAGED_STATUSES, page, size, featureQuery, descriptionQuery, feedbackQuery, status, project);
    }

    /**
     * Archive table: HUMAN_VERIFIED, most recently updated first. Paged for the UI.
     * Optional per-column fuzzy filters (feature, description, feedback) and
     * status filter apply across ALL rows before paging, so search spans every page.
     */
    public Page<FeatureRequest> completedPage(int page, int size) {
        return completedPage(page, size, null, null, null, null, null);
    }

    public Page<FeatureRequest> completedPage(int page, int size, String featureQuery, String descriptionQuery,
            String feedbackQuery, String status) {
        return completedPage(page, size, featureQuery, descriptionQuery, feedbackQuery, status, null);
    }

    public Page<FeatureRequest> completedPage(int page, int size, String featureQuery, String descriptionQuery,
            String feedbackQuery, String status, String project) {
        return pagedByStatuses(DONE_STATUSES, page, size, featureQuery, descriptionQuery, feedbackQuery, status, project);
    }

    private Page<FeatureRequest> pagedByStatuses(List<Status> statuses, int page, int size, String featureQuery,
            String descriptionQuery, String feedbackQuery, String status, String project) {
        int safePage = Math.max(0, page);
        PageRequest pageable = PageRequest.of(safePage, size, Sort.by(Sort.Order.desc("updatedAt")));
        Status only = parseStatus(status);
        if (only != null && !statuses.contains(only)) {
            return org.springframework.data.domain.Page.empty(pageable);
        }
        List<Status> targetStatuses = only != null ? List.of(only) : statuses;
        String cleanProject = (project != null && !project.isBlank()) ? project.trim() : null;
        boolean hasFuzzyQuery = (featureQuery != null && !featureQuery.isBlank())
                || (descriptionQuery != null && !descriptionQuery.isBlank())
                || (feedbackQuery != null && !feedbackQuery.isBlank());
        if (!hasFuzzyQuery) {
            return cleanProject != null
                    ? repository.findByProjectAndStatusIn(cleanProject, targetStatuses, pageable)
                    : repository.findByStatusIn(targetStatuses, pageable);
        }
        Sort sort = Sort.by(Sort.Order.desc("updatedAt"));
        List<FeatureRequest> ordered = cleanProject != null
                ? repository.findByProjectAndStatusIn(cleanProject, targetStatuses, sort)
                : repository.findByStatusIn(targetStatuses, sort);
        List<FeatureRequest> filtered = filterRequests(ordered, featureQuery, descriptionQuery, feedbackQuery, status);
        int from = Math.min(safePage * size, filtered.size());
        int to = Math.min(from + size, filtered.size());
        return new org.springframework.data.domain.PageImpl<>(filtered.subList(from, to), pageable, filtered.size());
    }

    /** Distinct statuses present globally (for the status filter dropdowns). */
    public List<Status> distinctStatuses() {
        return repository.findDistinctStatuses();
    }

    /** Distinct project tags present globally. */
    public List<String> distinctProjects() {
        return repository.findDistinctProjects();
    }

    private List<FeatureRequest> filterByProject(List<FeatureRequest> rows, String project) {
        if (project == null || project.isBlank()) {
            return rows;
        }
        String target = project.trim();
        return rows.stream().filter(r -> target.equalsIgnoreCase(r.getProject())).toList();
    }

    /**
     * Applies the optional status filter and the per-column fuzzy filters.
     * Each column query matches ONLY its own column (AND semantics across columns).
     */
    private List<FeatureRequest> filterRequests(List<FeatureRequest> rows, String featureQuery,
            String descriptionQuery, String feedbackQuery, String status) {
        Status only = parseStatus(status);
        List<String> featureTokens = tokenize(featureQuery);
        List<String> descriptionTokens = tokenize(descriptionQuery);
        List<String> feedbackTokens = tokenize(feedbackQuery);
        if (only == null && featureTokens.isEmpty() && descriptionTokens.isEmpty() && feedbackTokens.isEmpty()) {
            return rows;
        }
        List<FeatureRequest> out = new ArrayList<>(rows.size());
        for (FeatureRequest r : rows) {
            if (only != null && r.getStatus() != only) {
                continue;
            }
            if (!matchesFuzzyField(r.getFeature(), featureTokens)
                    || !matchesFuzzyField(r.getDescription(), descriptionTokens)
                    || !matchesFuzzyField(r.getCompletionFeedback(), feedbackTokens)) {
                continue;
            }
            out.add(r);
        }
        return out;
    }

    private Status parseStatus(String status) {
        if (status == null || status.isBlank()) {
            return null;
        }
        try {
            return Status.valueOf(status.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private List<String> tokenize(String query) {
        if (query == null || query.isBlank()) {
            return List.of();
        }
        return List.of(query.trim().toLowerCase().split("\\s+"));
    }

    /**
     * Fuzzy match of a single column: every query token must match that column,
     * either as a case-insensitive substring or — for tokens of 3+ chars — as a
     * near-miss of a single word (edit distance 1, or 2 for tokens of 6+ chars),
     * so typos and transpositions still find the row. Matching is token-based,
     * so word order does not matter. An empty token list always matches.
     */
    static boolean matchesFuzzyField(String field, List<String> tokens) {
        if (tokens.isEmpty()) {
            return true;
        }
        String lower = field == null ? "" : field.toLowerCase();
        List<String> words = new ArrayList<>();
        for (String w : lower.split("[^a-z0-9]+")) {
            if (!w.isBlank()) {
                words.add(w);
            }
        }
        String haystack = lower;
        for (String token : tokens) {
            if (haystack.contains(token)) {
                continue;
            }
            boolean hit = false;
            if (token.length() >= 3) {
                int maxDistance = token.length() >= 6 ? 2 : 1;
                for (String w : words) {
                    if (Math.abs(w.length() - token.length()) > maxDistance) {
                        continue;
                    }
                    if (levenshtein(w, token, maxDistance) <= maxDistance) {
                        hit = true;
                        break;
                    }
                }
            }
            if (!hit) {
                return false;
            }
        }
        return true;
    }

    /** Bounded Levenshtein distance with early exit above max (small strings only). */
    private static int levenshtein(String a, String b, int max) {
        int n = a.length();
        int m = b.length();
        int[] prev = new int[m + 1];
        int[] cur = new int[m + 1];
        for (int j = 0; j <= m; j++) {
            prev[j] = j;
        }
        for (int i = 1; i <= n; i++) {
            cur[0] = i;
            int rowMin = cur[0];
            for (int j = 1; j <= m; j++) {
                int cost = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
                cur[j] = Math.min(Math.min(prev[j] + 1, cur[j - 1] + 1), prev[j - 1] + cost);
                rowMin = Math.min(rowMin, cur[j]);
            }
            if (rowMin > max) {
                return max + 1;
            }
            int[] tmp = prev;
            prev = cur;
            cur = tmp;
        }
        return prev[m];
    }

    @Transactional
    public FeatureRequest create(String feature, String description) {
        return create(feature, description, true);
    }

    @Transactional
    public FeatureRequest create(String feature, String description, Boolean parallelizable) {
        return create(feature, description, parallelizable, null);
    }

    @Transactional
    public FeatureRequest create(String feature, String description, Boolean parallelizable, Boolean straightToCompleted) {
        return create(feature, description, parallelizable, straightToCompleted, null);
    }

    @Transactional
    public FeatureRequest create(String feature, String description, Boolean parallelizable, Boolean straightToCompleted, String project) {
        if (feature == null || feature.isBlank()) {
            throw new IllegalArgumentException("Feature must not be blank");
        }
        FeatureRequest request = new FeatureRequest(feature.trim(), description);
        if (project != null && !project.isBlank()) {
            request.setProject(project);
        }
        if (parallelizable != null) {
            request.setParallelizable(parallelizable);
        }
        if (straightToCompleted != null) {
            request.setStraightToCompleted(straightToCompleted);
        }
        request.setPriority(repository.maxPriorityByProject(request.getProject(), ACTIVE_STATUSES) + 1);
        FeatureRequest saved = repository.save(request);
        broadcast(saved);
        return saved;
    }

    /**
     * Persists a manual drag-and-drop ordering of the active table.
     * ids must be exactly the current active ids in the new top-to-bottom order;
     * priorities are rewritten 1..n so the column always reads 1,2,3...
     */
    @Transactional
    public List<FeatureRequest> reorder(List<Long> ids) {
        if (ids == null) {
            throw new IllegalArgumentException("ids must be provided");
        }
        if (ids.isEmpty()) {
            return List.of();
        }
        String project = repository.findById(ids.get(0))
                .map(FeatureRequest::getProject)
                .orElse("default");
        List<FeatureRequest> active = repository.findOrderedByProject(project, ACTIVE_STATUSES);
        if (ids.size() != active.size() || !new HashSet<>(ids).containsAll(active.stream().map(FeatureRequest::getId).toList())) {
            throw new IllegalArgumentException("ids must be exactly the current active request ids in the new order");
        }
        List<FeatureRequest> result = new ArrayList<>(ids.size());
        for (int i = 0; i < ids.size(); i++) {
            Long id = ids.get(i);
            FeatureRequest r = active.stream().filter(a -> a.getId().equals(id)).findFirst().orElseThrow();
            r.setPriority(i + 1);
            result.add(r);
        }
        List<FeatureRequest> saved = repository.saveAll(result);
        broadcast(saved);
        return saved;
    }

    /**
     * Nudges one active row up/down or to the top/bottom of the active table.
     * direction must be one of up, down, top, bottom. Rows already at the edge
     * stay put (still returns the row). Only active statuses (OPEN /
     * IN_PROGRESS / REOPENED) can be prioritized; completed rows are ordered
     * by recency instead. Priorities are rewritten 1..n like on every reorder.
     */
    @Transactional
    public FeatureRequest move(Long id, String direction) {
        FeatureRequest request = getOrThrow(id);
        if (!ACTIVE_STATUSES.contains(request.getStatus())) {
            throw new IllegalStateException("Only active requests can be reprioritized");
        }
        String dir = direction != null ? direction.trim().toLowerCase() : null;
        if (!"up".equals(dir) && !"down".equals(dir) && !"top".equals(dir) && !"bottom".equals(dir)) {
            throw new IllegalArgumentException("direction must be one of up, down, top, bottom");
        }
        List<FeatureRequest> active = new ArrayList<>(
                repository.findOrderedByProject(request.getProject(), ACTIVE_STATUSES).stream()
                        .filter(a -> a.getId() != null)
                        .toList());
        int at = -1;
        for (int i = 0; i < active.size(); i++) {
            if (active.get(i).getId().equals(id)) {
                at = i;
                break;
            }
        }
        if (at < 0) {
            throw new IllegalStateException("Only active requests can be reprioritized");
        }
        FeatureRequest row = active.remove(at);
        int insertAt = switch (dir) {
            case "up" -> Math.max(0, at - 1);
            case "down" -> Math.min(active.size(), at + 1);
            case "top" -> 0;
            default -> active.size();
        };
        active.add(insertAt, row);
        for (int i = 0; i < active.size(); i++) {
            active.get(i).setPriority(i + 1);
        }
        repository.saveAll(active);
        broadcast(row);
        return row;
    }

    @Transactional
    public FeatureRequest updateTexts(Long id, String feature, String description) {
        return updateTexts(id, feature, description, null);
    }

    @Transactional
    public FeatureRequest updateTexts(Long id, String feature, String description, Boolean parallelizable) {
        return updateTexts(id, feature, description, parallelizable, null);
    }

    @Transactional
    public FeatureRequest updateTexts(Long id, String feature, String description, Boolean parallelizable, Boolean straightToCompleted) {
        return updateTexts(id, feature, description, parallelizable, straightToCompleted, null);
    }

    @Transactional
    public FeatureRequest updateTexts(Long id, String feature, String description, Boolean parallelizable, Boolean straightToCompleted, Boolean lastReopenNoPenalty) {
        FeatureRequest request = getOrThrow(id);
        if (feature != null && !feature.isBlank()) {
            request.setFeature(feature.trim());
        }
        if (description != null) {
            request.setDescription(description);
        }
        if (parallelizable != null) {
            request.setParallelizable(parallelizable);
        }
        if (straightToCompleted != null) {
            request.setStraightToCompleted(straightToCompleted);
        }
        if (lastReopenNoPenalty != null && lastReopenNoPenalty != request.isLastReopenNoPenalty()) {
            request.setLastReopenNoPenalty(lastReopenNoPenalty);
            if (lastReopenNoPenalty) {
                request.setReopenCount(Math.max(0, request.getReopenCount() - 1));
            } else {
                request.setReopenCount(request.getReopenCount() + 1);
            }
        }
        FeatureRequest saved = repository.save(request);
        broadcast(saved);
        return saved;
    }

    /** Advances one step without feedback. Kept for call sites that only move the status. */
    @Transactional
    public FeatureRequest advance(Long id) {
        return advance(id, null);
    }

    /**
     * Moves one step forward along OPEN -&gt; IN_PROGRESS -&gt; COMPLETED -&gt; HUMAN_VERIFIED.
     * REOPENED (rework) advances back to IN_PROGRESS. Advancement is owned by the
     * LLM agent via the API; the web UI offers no advance buttons.
     * A feedback note is recorded — but only when this step lands on COMPLETED:
     * it is the agent's completion report (what changed, where, how to verify),
     * shown read-only in the UI. Re-completing after a reopen replaces it.
     * On-hold requests must be unheld first; verified requests are terminal (use reopen).
     */
    @Transactional
    public FeatureRequest advance(Long id, String feedback) {
        FeatureRequest request = getOrThrow(id);
        if (request.isOnHold()) {
            throw new IllegalStateException("Request is on hold; remove it from hold before advancing");
        }
        Status current = request.getStatus();
        Status next = switch (current) {
            case OPEN -> Status.IN_PROGRESS;
            case REOPENED -> Status.IN_PROGRESS;
            case TIMED_OUT -> Status.IN_PROGRESS;
            case IN_PROGRESS -> request.isStraightToCompleted() ? Status.HUMAN_VERIFIED : Status.COMPLETED;
            case COMPLETED -> Status.HUMAN_VERIFIED;
            case HUMAN_VERIFIED ->
                    throw new IllegalStateException("Request is already human verified; use reopen to move it back");
        };
        if (next == Status.COMPLETED || (current == Status.IN_PROGRESS && next == Status.HUMAN_VERIFIED)) {
            if (feedback == null || feedback.isBlank()) {
                throw new IllegalArgumentException("Completion feedback is required when completing a request");
            }
            request.setCompletedAt(java.time.LocalDateTime.now());
            request.setEverCompleted(true);
            request.setCompletionFeedback(feedback.trim());
        }
        request.setStatus(next);
        FeatureRequest saved = repository.save(request);
        broadcast(saved);
        return saved;
    }

    /**
     * Sends a COMPLETED or HUMAN_VERIFIED request to REOPENED for another iteration.
     * Any prior completion feedback is archived chronologically into the description
     * before appending the reopen note, and completionFeedback is cleared for the next pass.
     */
    @Transactional
    public FeatureRequest reopen(Long id, String comment) {
        return reopen(id, comment, false);
    }

    @Transactional
    public FeatureRequest reopen(Long id, String comment, boolean noPenalty) {
        FeatureRequest request = getOrThrow(id);
        if (request.getStatus() != Status.COMPLETED && request.getStatus() != Status.HUMAN_VERIFIED) {
            throw new IllegalStateException("Only completed or human verified requests can be reopened");
        }
        request.setStatus(Status.REOPENED);
        request.setLastReopenNoPenalty(noPenalty);
        if (!noPenalty) {
            request.setReopenCount(request.getReopenCount() + 1);
        }
        java.time.format.DateTimeFormatter fmt = java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
        StringBuilder appended = new StringBuilder();
        String previousFeedback = request.getCompletionFeedback();
        if (previousFeedback != null && !previousFeedback.isBlank()) {
            java.time.LocalDateTime completedAt = request.getCompletedAt() != null
                    ? request.getCompletedAt()
                    : java.time.LocalDateTime.now();
            appended.append("\n\n---\n**Completed** (")
                    .append(completedAt.format(fmt))
                    .append("): ")
                    .append(previousFeedback.trim());
            request.setCompletionFeedback(null);
        }
        String stamp = java.time.LocalDateTime.now().format(fmt);
        if (comment != null && !comment.isBlank()) {
            appended.append("\n\n---\n**Reopened** (")
                    .append(stamp)
                    .append("): ")
                    .append(comment.trim());
        } else if (appended.length() > 0) {
            appended.append("\n\n---\n**Reopened** (")
                    .append(stamp)
                    .append(")");
        }
        if (appended.length() > 0) {
            String current = request.getDescription();
            String base = current == null ? "" : current;
            String addition = base.isBlank()
                    ? appended.toString().replaceFirst("^\\n+---\\n", "")
                    : appended.toString();
            request.setDescription(base + addition);
        }
        // Reopened work moves either to the bottom (when reopenToBottom=true) or back to the top (priority 1).
        boolean moveToBottom = Boolean.TRUE.equals(getSettings().get("reopenToBottom"));
        List<FeatureRequest> active = repository.findOrderedByProject(request.getProject(), ACTIVE_STATUSES).stream()
                .filter(a -> !a.getId().equals(request.getId()))
                .toList();
        if (moveToBottom) {
            for (int i = 0; i < active.size(); i++) {
                active.get(i).setPriority(i + 1);
            }
            request.setPriority(active.size() + 1);
        } else {
            for (int i = 0; i < active.size(); i++) {
                active.get(i).setPriority(i + 2);
            }
            request.setPriority(1);
        }
        List<FeatureRequest> toSave = new ArrayList<>(active);
        toSave.add(request);
        repository.saveAll(toSave);
        broadcast(request);
        return request;
    }

    /** Toggles the on-hold side flag. Not applicable to verified (terminal) requests. */
    @Transactional
    public FeatureRequest setOnHold(Long id, boolean onHold) {
        FeatureRequest request = getOrThrow(id);
        if (request.getStatus() == Status.HUMAN_VERIFIED) {
            throw new IllegalStateException("Human verified requests cannot be put on hold");
        }
        request.setOnHold(onHold);
        FeatureRequest saved = repository.save(request);
        broadcast(saved);
        return saved;
    }

    @Transactional
    public void delete(Long id) {
        FeatureRequest target = getOrThrow(id);
        String project = target.getProject();
        repository.deleteById(id);
        // Close the gap so the active table always reads 1,2,3...
        List<FeatureRequest> active = repository.findOrderedByProject(project, ACTIVE_STATUSES);
        for (int i = 0; i < active.size(); i++) {
            active.get(i).setPriority(i + 1);
        }
        repository.saveAll(active);
        broadcast(Map.of("deletedId", id));
    }

    public static final int DEFAULT_TIMEOUT_MINUTES = 180;

    public Map<String, Object> getSettings() {
        FeatureRequestSettings settings = settingsRepository == null
                ? new FeatureRequestSettings(1, DEFAULT_TIMEOUT_MINUTES, false)
                : settingsRepository.findById(1L).orElseGet(() -> new FeatureRequestSettings(1, DEFAULT_TIMEOUT_MINUTES, false));
        return Map.of(
                "allowedParallelization", Math.max(1, settings.getAllowedParallelization()),
                "timeoutMinutes", Math.max(1, settings.getTimeoutMinutes()),
                "reopenToBottom", settings.isReopenToBottom(),
                "lastSubTab", settings.getLastSubTab()
        );
    }

    @Transactional
    public Map<String, Object> updateSettings(int allowedParallelization) {
        return updateSettings(allowedParallelization, null, null, null);
    }

    @Transactional
    public Map<String, Object> updateSettings(Integer allowedParallelization, Integer timeoutMinutes) {
        return updateSettings(allowedParallelization, timeoutMinutes, null, null);
    }

    @Transactional
    public Map<String, Object> updateSettings(Integer allowedParallelization, Integer timeoutMinutes, Boolean reopenToBottom) {
        return updateSettings(allowedParallelization, timeoutMinutes, reopenToBottom, null);
    }

    @Transactional
    public Map<String, Object> updateSettings(Integer allowedParallelization, Integer timeoutMinutes, Boolean reopenToBottom, String lastSubTab) {
        FeatureRequestSettings settings = settingsRepository == null
                ? new FeatureRequestSettings(1, DEFAULT_TIMEOUT_MINUTES, false)
                : settingsRepository.findById(1L).orElseGet(() -> new FeatureRequestSettings(1, DEFAULT_TIMEOUT_MINUTES, false));
        if (allowedParallelization != null) {
            settings.setAllowedParallelization(Math.max(1, allowedParallelization));
        }
        if (timeoutMinutes != null) {
            settings.setTimeoutMinutes(Math.max(1, timeoutMinutes));
        }
        if (reopenToBottom != null) {
            settings.setReopenToBottom(reopenToBottom);
        }
        if (FeatureRequestSettings.isValidSubTab(lastSubTab)) {
            settings.setLastSubTab(lastSubTab);
        }
        if (settingsRepository != null) {
            settingsRepository.save(settings);
        }
        Map<String, Object> payload = Map.of(
                "allowedParallelization", Math.max(1, settings.getAllowedParallelization()),
                "timeoutMinutes", Math.max(1, settings.getTimeoutMinutes()),
                "reopenToBottom", settings.isReopenToBottom(),
                "lastSubTab", settings.getLastSubTab()
        );
        broadcast(payload);
        expireTimedOutRequests(Math.max(1, settings.getTimeoutMinutes()));
        return payload;
    }

    @org.springframework.scheduling.annotation.Scheduled(fixedDelay = 60_000)
    @Transactional
    public int expireTimedOutRequests() {
        int timeoutMinutes = ((Number) getSettings().get("timeoutMinutes")).intValue();
        return expireTimedOutRequests(timeoutMinutes);
    }

    @Transactional
    public int expireTimedOutRequests(int timeoutMinutes) {
        java.time.LocalDateTime cutoff = java.time.LocalDateTime.now().minusMinutes(Math.max(1, timeoutMinutes));
        List<FeatureRequest> inProgress = repository.findOrdered(List.of(Status.IN_PROGRESS));
        int expiredCount = 0;
        for (FeatureRequest r : inProgress) {
            java.time.LocalDateTime since = r.getUpdatedAt() != null ? r.getUpdatedAt() : r.getCreatedAt();
            if (since != null && since.isBefore(cutoff)) {
                r.setStatus(Status.TIMED_OUT);
                FeatureRequest saved = repository.save(r);
                broadcast(saved);
                expiredCount++;
            }
        }
        return expiredCount;
    }

    public Map<String, Object> getAccuracy() {
        return getAccuracy(null);
    }

    public Map<String, Object> getAccuracy(String project) {
        List<FeatureRequest> all = filterByProject(repository.findAll(), project);
        List<FeatureRequest> tracked = all.stream()
                .filter(r -> r.isEverCompleted()
                        || r.getStatus() == Status.COMPLETED
                        || r.getStatus() == Status.HUMAN_VERIFIED
                        || r.getReopenCount() > 0)
                .sorted(java.util.Comparator.comparing(r ->
                        r.getCompletedAt() != null ? r.getCompletedAt()
                                : (r.getUpdatedAt() != null ? r.getUpdatedAt() : r.getCreatedAt())))
                .toList();
        long totalCompleted = tracked.size();
        long totalReopens = tracked.stream()
                .mapToLong(r -> Math.max(0, r.getReopenCount()))
                .sum();
        double accuracyPct = totalCompleted == 0
                ? 100.0
                : Math.max(0.0, Math.round(((double) (totalCompleted - totalReopens) / totalCompleted) * 1000.0) / 10.0);

        List<Map<String, Object>> history = new ArrayList<>();
        long runningCompleted = 0;
        long runningReopens = 0;
        Map<String, Long> countsByDay = new java.util.TreeMap<>(java.util.Comparator.reverseOrder());
        for (FeatureRequest r : tracked) {
            runningCompleted++;
            runningReopens += Math.max(0, r.getReopenCount());
            double pct = Math.max(0.0, Math.round(((double) (runningCompleted - runningReopens) / runningCompleted) * 1000.0) / 10.0);
            history.add(Map.of("id", r.getId(), "value", pct));
            if (r.isEverCompleted()
                    || r.getStatus() == Status.COMPLETED
                    || r.getStatus() == Status.HUMAN_VERIFIED
                    || r.getCompletedAt() != null) {
                java.time.LocalDateTime ts = r.getCompletedAt() != null ? r.getCompletedAt()
                        : (r.getUpdatedAt() != null ? r.getUpdatedAt() : r.getCreatedAt());
                if (ts != null) {
                    countsByDay.merge(ts.toLocalDate().toString(), 1L, Long::sum);
                }
            }
        }
        List<Map<String, Object>> dailyCompleted = countsByDay.entrySet().stream()
                .map(e -> Map.<String, Object>of("date", e.getKey(), "count", e.getValue()))
                .toList();
        return Map.of(
                "totalCompleted", totalCompleted,
                "totalReopens", totalReopens,
                "accuracyPct", accuracyPct,
                "history", history,
                "dailyCompleted", dailyCompleted
        );
    }

    /**
     * Computes the deterministic next batch of requests to dispatch in strict priority order,
     * respecting allowedParallelization, parallelizable=false barriers, onHold flags, and same-scope collisions.
     */
    @Transactional
    public Map<String, Object> getNextDispatchBatch() {
        return getNextDispatchBatch(null);
    }

    @Transactional
    public Map<String, Object> getNextDispatchBatch(String project) {
        Map<String, Object> settings = getSettings();
        int allowed = ((Number) settings.get("allowedParallelization")).intValue();
        int timeoutMinutes = ((Number) settings.get("timeoutMinutes")).intValue();
        expireTimedOutRequests(timeoutMinutes);
        List<FeatureRequest> active = filterByProject(repository.findOrdered(ACTIVE_STATUSES), project).stream()
                .sorted(java.util.Comparator.comparingInt(r -> r.getStatus() == Status.TIMED_OUT ? 0 : 1))
                .toList();

        List<FeatureRequest> inProgress = active.stream()
                .filter(r -> r.getStatus() == Status.IN_PROGRESS)
                .toList();

        boolean blockedByExclusiveInFlight = inProgress.stream()
                .anyMatch(r -> !r.isParallelizable());

        int availableSlots = blockedByExclusiveInFlight
                ? 0
                : Math.max(0, allowed - inProgress.size());

        List<FeatureRequest> selected = new ArrayList<>();
        List<Map<String, Object>> deferred = new ArrayList<>();

        if (availableSlots > 0) {
            java.util.Set<String> activeScopes = new java.util.LinkedHashSet<>();
            for (FeatureRequest r : inProgress) {
                activeScopes.add(featureScope(r.getFeature()));
            }

            for (FeatureRequest candidate : active) {
                if (selected.size() >= availableSlots) {
                    break;
                }
                if (candidate.getStatus() == Status.IN_PROGRESS || candidate.isOnHold()) {
                    continue;
                }
                if (!candidate.isParallelizable()) {
                    if (inProgress.isEmpty() && selected.isEmpty()) {
                        selected.add(candidate);
                    } else {
                        deferred.add(Map.of(
                                "id", candidate.getId(),
                                "priority", candidate.getPriority() == null ? 0 : candidate.getPriority(),
                                "feature", candidate.getFeature(),
                                "reason", "NON_PARALLELIZABLE_WAIT_FOR_IDLE"
                        ));
                    }
                    break;
                }

                String scope = featureScope(candidate.getFeature());
                if (activeScopes.contains(scope)) {
                    deferred.add(Map.of(
                            "id", candidate.getId(),
                            "priority", candidate.getPriority() == null ? 0 : candidate.getPriority(),
                            "feature", candidate.getFeature(),
                            "reason", "SAME_SCOPE_COLLISION:" + scope
                    ));
                    continue;
                }

                selected.add(candidate);
                activeScopes.add(scope);
            }
        }

        Map<String, Object> response = new java.util.LinkedHashMap<>();
        response.put("allowedParallelization", allowed);
        response.put("inProgressCount", inProgress.size());
        response.put("availableSlots", availableSlots);
        response.put("blockedByExclusiveInFlight", blockedByExclusiveInFlight);
        response.put("selected", selected);
        response.put("deferred", deferred);
        return response;
    }

    static String featureScope(String feature) {
        if (feature == null || feature.isBlank()) {
            return "general";
        }
        String trimmed = feature.trim();
        int slashIdx = trimmed.indexOf('/');
        String root = slashIdx >= 0 ? trimmed.substring(0, slashIdx) : trimmed;
        String normalized = root.trim().toLowerCase(java.util.Locale.ROOT);
        return normalized.isEmpty() ? "general" : normalized;
    }

    private FeatureRequest getOrThrow(Long id) {
        return repository.findById(id)
                .orElseThrow(() -> new NoSuchElementException("Feature request not found: " + id));
    }
}
