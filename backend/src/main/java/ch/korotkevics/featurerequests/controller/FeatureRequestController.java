package ch.korotkevics.featurerequests.controller;

import ch.korotkevics.featurerequests.domain.FeatureRequest;
import ch.korotkevics.featurerequests.service.FeatureRequestService;
import org.springframework.data.domain.Page;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

/**
 * CRUD + workflow API for Maintenance -&gt; Feature Requests.
 *
 * Intended for two consumers: the Maintenance web UI and any LLM coding tool.
 * An LLM tool should start at GET /api/requests/guide, which is a
 * machine-readable announcement of this whole API (endpoints, schemas, workflow).
 */
@RestController
@RequestMapping({"/api/requests", "/api/maintenance/requests"})
public class FeatureRequestController {

    private final FeatureRequestService service;

    public FeatureRequestController(FeatureRequestService service) {
        this.service = service;
    }

    @GetMapping
    public List<FeatureRequest> list(@RequestParam(required = false) String project) {
        return service.listAll(project);
    }

    /**
     * Active work table (OPEN / IN_PROGRESS / REOPENED), paged, priority 1..n first.
     * Optional per-column fuzzy filters ?feature= / ?description= (each matches only
     * its own column) and optional exact status filter ?status= — all apply across
     * ALL rows before paging, so they span every page.
     */
    @GetMapping("/active")
    public Page<FeatureRequest> active(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestParam(required = false) String feature,
            @RequestParam(required = false) String description,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String project) {
        return service.activePage(page, Math.min(size, 100), feature, description, status, project);
    }

    /**
     * Staged table (COMPLETED, awaiting human verification), paged, most recent first.
     * Optional per-column fuzzy filters ?feature= / ?description= / ?feedback=
     * (completionFeedback, each matches only its own column) and optional exact
     * status filter ?status= — all apply across ALL rows before paging.
     */
    @GetMapping("/staged")
    public Page<FeatureRequest> staged(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestParam(required = false) String feature,
            @RequestParam(required = false) String description,
            @RequestParam(required = false) String feedback,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String project) {
        return service.stagedPage(page, Math.min(size, 100), feature, description, feedback, status, project);
    }

    /**
     * Archive table (HUMAN_VERIFIED), paged, most recent first.
     * Optional per-column fuzzy filters ?feature= / ?description= / ?feedback=
     * (completionFeedback, each matches only its own column) and optional exact
     * status filter ?status= — all apply across ALL rows before paging.
     */
    @GetMapping("/completed")
    public Page<FeatureRequest> completed(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestParam(required = false) String feature,
            @RequestParam(required = false) String description,
            @RequestParam(required = false) String feedback,
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String project) {
        return service.completedPage(page, Math.min(size, 100), feature, description, feedback, status, project);
    }

    /** Distinct statuses present globally (for the UI status filter dropdowns). */
    @GetMapping("/statuses")
    public List<String> statuses() {
        return service.distinctStatuses().stream().map(Enum::name).sorted().toList();
    }

    /** Distinct project tags present globally. */
    @GetMapping("/projects")
    public List<String> projects() {
        return service.distinctProjects();
    }

    @GetMapping("/{id}")
    public FeatureRequest getById(@PathVariable Long id) {
        try {
            return service.getById(id);
        } catch (NoSuchElementException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage(), e);
        }
    }

    /**
     * Persist a manual drag-and-drop ordering of the active table.
     * Body: {"ids": [..]} — exactly the current active ids, top to bottom.
     */
    @PostMapping("/order")
    public List<FeatureRequest> reorder(@RequestBody Map<String, List<Long>> body) {
        try {
            return service.reorder(body != null ? body.get("ids") : null);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
        }
    }

    /**
     * Nudge one active row: body {"direction": "up" | "down" | "top" | "bottom"}.
     * Alternative to sending the full new order via POST /order after drag-and-drop.
     * 400 on unknown direction, 409 when the row is not active.
     */
    @PostMapping("/{id}/move")
    public FeatureRequest move(@PathVariable Long id, @RequestBody(required = false) Map<String, String> body) {
        try {
            String direction = body != null ? body.get("direction") : null;
            return service.move(id, direction);
        } catch (NoSuchElementException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage(), e);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
        } catch (IllegalStateException | ObjectOptimisticLockingFailureException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage(), e);
        }
    }

    @PostMapping
    public FeatureRequest create(@RequestBody Map<String, Object> body) {
        try {
            String feature = body != null && body.get("feature") != null ? body.get("feature").toString() : null;
            String description = body != null && body.get("description") != null ? body.get("description").toString() : null;
            String project = body != null && body.get("project") != null ? body.get("project").toString() : null;
            Boolean parallelizable = body != null && body.get("parallelizable") instanceof Boolean b ? b : null;
            Boolean straightToCompleted = body != null && body.get("straightToCompleted") instanceof Boolean b ? b : null;
            return service.create(feature, description, parallelizable, straightToCompleted, project);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
        }
    }

    @PatchMapping("/{id}")
    public FeatureRequest updateTexts(@PathVariable Long id, @RequestBody Map<String, Object> body) {
        try {
            String feature = body != null && body.get("feature") != null ? body.get("feature").toString() : null;
            String description = body != null && body.get("description") != null ? body.get("description").toString() : null;
            Boolean parallelizable = body != null && body.get("parallelizable") instanceof Boolean b ? b : null;
            Boolean straightToCompleted = body != null && body.get("straightToCompleted") instanceof Boolean b ? b : null;
            Boolean lastReopenNoPenalty = body != null && body.get("lastReopenNoPenalty") instanceof Boolean b ? b : null;
            return service.updateTexts(id, feature, description, parallelizable, straightToCompleted, lastReopenNoPenalty);
        } catch (NoSuchElementException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage(), e);
        }
    }

    @GetMapping("/settings")
    public Map<String, Object> getSettings() {
        return service.getSettings();
    }

    @PutMapping("/settings")
    public Map<String, Object> updateSettings(@RequestBody Map<String, Object> body) {
        Integer allowed = (body != null && body.get("allowedParallelization") instanceof Number n)
                ? n.intValue()
                : null;
        Integer timeoutMinutes = (body != null && body.get("timeoutMinutes") instanceof Number t)
                ? t.intValue()
                : null;
        Boolean reopenToBottom = (body != null && body.get("reopenToBottom") instanceof Boolean b)
                ? b
                : null;
        String lastSubTab = (body != null && body.get("lastSubTab") instanceof String s)
                ? s
                : null;
        return service.updateSettings(allowed, timeoutMinutes, reopenToBottom, lastSubTab);
    }

    @GetMapping("/accuracy")
    public Map<String, Object> getAccuracy(@RequestParam(required = false) String project) {
        return service.getAccuracy(project);
    }

    @GetMapping("/next-batch")
    public Map<String, Object> getNextBatch(@RequestParam(required = false) String project) {
        return service.getNextDispatchBatch(project);
    }

    @PostMapping("/{id}/advance")
    public FeatureRequest advance(@PathVariable Long id, @RequestBody(required = false) Map<String, String> body) {
        try {
            String feedback = body != null ? body.get("feedback") : null;
            return service.advance(id, feedback);
        } catch (NoSuchElementException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage(), e);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
        } catch (IllegalStateException | ObjectOptimisticLockingFailureException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage(), e);
        }
    }

    @PostMapping("/{id}/reopen")
    public FeatureRequest reopen(@PathVariable Long id, @RequestBody(required = false) Map<String, Object> body) {
        try {
            Object rawComment = body != null ? body.get("comment") : null;
            String comment = rawComment != null ? String.valueOf(rawComment) : null;
            boolean noPenalty = body != null && Boolean.TRUE.equals(body.get("noPenalty"));
            return service.reopen(id, comment, noPenalty);
        } catch (NoSuchElementException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage(), e);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
        } catch (IllegalStateException | ObjectOptimisticLockingFailureException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage(), e);
        }
    }

    @PostMapping("/{id}/hold")
    public FeatureRequest setOnHold(@PathVariable Long id, @RequestBody Map<String, Boolean> body) {
        try {
            return service.setOnHold(id, Boolean.TRUE.equals(body.get("onHold")));
        } catch (NoSuchElementException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage(), e);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
        } catch (IllegalStateException | ObjectOptimisticLockingFailureException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage(), e);
        }
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        try {
            service.delete(id);
            return ResponseEntity.noContent().build();
        } catch (NoSuchElementException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage(), e);
        }
    }

    /**
     * Machine-readable announcement of this API for LLM coding tools.
     * Fetch this first; it describes every endpoint, the status workflow and the
     * conventions an AI agent must follow when working with feature requests.
     */
    @GetMapping("/guide")
    public Map<String, Object> llmGuide() {
        Map<String, Object> guide = new LinkedHashMap<>();
        guide.put("name", "Feature Requests API");
        guide.put("version", "1.9");
        guide.put("settings", service.getSettings());
        guide.put("accuracy", service.getAccuracy());
        guide.put("description", "Tracker for app improvement requests filed by the user (manually or via "
                + "long-press suggestion capture in the web UI). An LLM coding tool uses this API to read "
                + "open tasks, implement them, and move them through the workflow.");
        guide.put("baseUrl", "/api/requests");
        guide.put("statusFlow", List.of("OPEN", "IN_PROGRESS", "COMPLETED", "HUMAN_VERIFIED", "REOPENED"));
        guide.put("rules", List.of(
                "Advance strictly one step at a time via POST /{id}/advance: OPEN -> IN_PROGRESS -> COMPLETED -> HUMAN_VERIFIED. REOPENED advances back to IN_PROGRESS.",
                "The web UI has no advance buttons: the LLM agent owns all advancement (the human drives it from the command line).",
                "An AI agent must stop at COMPLETED unless the human explicitly confirms verification; only then advance a COMPLETED request to HUMAN_VERIFIED. Never advance without being asked.",
                "If the human is not satisfied, they reopen the request via POST /{id}/reopen {\"comment\": \"why\"} (UI: Reopen button with a comment box). Reopen works from COMPLETED or HUMAN_VERIFIED, moves to REOPENED, and appends the comment to the description.",
                "onHold is a side flag: an on-hold request cannot advance until released via POST /{id}/hold {\"onHold\": false}. HUMAN_VERIFIED requests cannot be put on hold.",
                "The 'feature' field is a breadcrumb 'App / Page / Section' captured by long-press in the UI; use it to locate the code to change.",
                "The 'description' field is Markdown; render it as Markdown, never as plain text. On a REOPENED request, read the appended **Reopened** note first — it explains what to fix on this pass.",
                "When you complete the work, include {\"feedback\": \"...\"} in the POST /{id}/advance body: a short report of what was changed, where, and how the human can verify it. It is stored read-only and shown in the UI; the human cannot edit it. Reopening archives prior feedback chronologically into the description so the full conversation is preserved.",
                "The UI shows three paged tables: the active table (GET /active: OPEN / IN_PROGRESS / REOPENED, ordered by 'priority' 1..n), the staged table (GET /staged: COMPLETED, awaiting human verification via Verify or Reopen), and the completed archive table (GET /completed: HUMAN_VERIFIED). Work the active table top-down — priority 1 first.",
                "Humans reorder the active table by drag-and-drop (POST /order); priorities are rewritten 1..n on every reorder, delete and reopen, so the column always reads 1,2,3...",
                "Humans can also nudge one active row without dragging: POST /{id}/move {\"direction\": \"up\" | \"down\" | \"top\" | \"bottom\"} — the UI offers up / down / to-top / to-bottom buttons that call it.",
                "Parallelization & Priority-First Dispatch: GET/PUT /api/requests/settings exposes allowedParallelization (default 1). Always scan the active table strictly top-down (lowest priority number first, skipping onHold=true and already IN_PROGRESS items). When allowedParallelization > 1, dispatch the highest-priority eligible parallelizable=true items in strict priority order. ONLY skip/defer an item when its target service/feature/workspace would collide with an already-running worker (same microservice or shared files, to avoid concurrent edit/rebuild races in the shared workspace), unless the items can run in isolated workspaces (e.g. workspace='branch') or touch strictly disjoint sub-components. Never jump past an eligible higher-priority item to pick lower-priority work. Any request with parallelizable=false MUST run alone (wait for all in-flight workers to finish before starting, and hold all other dispatches until it finishes).",
                "Accuracy (read-only reward metric): GET /api/requests/accuracy tracks totalCompleted (counted at most once per item, even if reopened) vs totalReopens as accuracyPct. Maximize accuracy toward 100% by verifying thoroughly before completing."));
        guide.put("requestSchema", Map.of(
                "id", "long (read-only)",
                "uuid", "UUID string (read-only, unique, immutable)",
                "feature", "string, required on create, e.g. 'Overview / P&L Chart'",
                "description", "string (Markdown), optional",
                "status", "one of OPEN, IN_PROGRESS, COMPLETED, HUMAN_VERIFIED, REOPENED (read-only, changed via advance/reopen)",
                "onHold", "boolean (changed via POST /{id}/hold)",
                "completionFeedback", "string (Markdown), read-only completion report written by the LLM when moving to COMPLETED; shown in the UI, never set via PATCH /{id}",
                "priority", "integer 1..n, position in the active table (null for pre-priority rows; changed via POST /order)",
                "createdAt", "datetime (read-only)",
                "updatedAt", "datetime (read-only)"));
        guide.put("endpoints", List.of(
                Map.of("method", "GET", "path", "/api/requests",
                        "description", "List all requests, most recently updated first."),
                Map.of("method", "GET", "path", "/api/requests/{id}",
                        "description", "Fetch a single request by id."),
                Map.of("method", "POST", "path", "/api/requests",
                        "description", "File a new request.",
                        "body", Map.of("feature", "Overview / P&L Chart",
                                "description", "Add a 5y toggle. The chart lives in `frontend-overview`.")),
                Map.of("method", "PATCH", "path", "/api/requests/{id}",
                        "description", "Edit feature and/or description text.",
                        "body", Map.of("feature", "New breadcrumb", "description", "Updated **Markdown**.")),
                Map.of("method", "POST", "path", "/api/requests/{id}/advance",
                        "description", "Move exactly one step forward in the status flow (REOPENED goes back to IN_PROGRESS). 409 when on hold or already verified.",
                        "body", Map.of("feedback", "optional, stored as read-only completionFeedback only when this step lands on COMPLETED")),
                Map.of("method", "POST", "path", "/api/requests/{id}/reopen",
                        "description", "Move a COMPLETED or HUMAN_VERIFIED request to REOPENED for another iteration. 409 otherwise.",
                        "body", Map.of("comment", "optional: why it is reopened, appended to the description")),
                Map.of("method", "POST", "path", "/api/requests/{id}/hold",
                        "description", "Set or clear the on-hold flag.",
                        "body", Map.of("onHold", true)),
                Map.of("method", "DELETE", "path", "/api/requests/{id}",
                        "description", "Delete a request permanently. Remaining active rows are renumbered 1..n.",
                        "body", "empty"),
                Map.of("method", "GET", "path", "/api/requests/active?page=0&size=10&feature=chart&description=toggle&status=OPEN",
                        "description", "Paged active work table (OPEN / IN_PROGRESS / REOPENED), priority 1..n first. This is what the UI shows and what you should work top-down. Optional per-column fuzzy filters feature/description (each matches only its own column, token-based, typo-tolerant) and optional exact status filter.",
                        "body", "empty"),
                Map.of("method", "GET", "path", "/api/requests/staged?page=0&size=10&feature=chart&feedback=wired",
                        "description", "Paged staged table (COMPLETED, awaiting human verification), most recent first. Optional per-column fuzzy filters feature/description/feedback (completionFeedback, each matches only its own column).",
                        "body", "empty"),
                Map.of("method", "GET", "path", "/api/requests/completed?page=0&size=10&feature=chart&feedback=wired&status=HUMAN_VERIFIED",
                        "description", "Paged archive table (HUMAN_VERIFIED), most recent first. Optional per-column fuzzy filters feature/description/feedback (completionFeedback, each matches only its own column) and optional exact status filter.",
                        "body", "empty"),
                Map.of("method", "GET", "path", "/api/requests/statuses",
                        "description", "Distinct statuses present globally (for the UI status filter dropdowns).",
                        "body", "empty"),
                Map.of("method", "POST", "path", "/api/requests/order",
                        "description", "Persist a new top-to-bottom order of the active table after drag-and-drop. 400 unless ids are exactly the current active ids.",
                        "body", Map.of("ids", List.of(3, 1, 2))),
                Map.of("method", "POST", "path", "/api/requests/{id}/move",
                        "description", "Nudge one active row up/down or to the top/bottom of the active table as an alternative to dragging. 400 on unknown direction, 409 when the row is not active.",
                        "body", Map.of("direction", "up")),
                Map.of("method", "GET", "path", "/api/requests/next-batch",
                        "description", "Deterministic server-side dispatch plan computing the next batch of eligible requests in strict priority order, enforcing allowedParallelization, parallelizable=false barriers, and same-scope collision deferral.",
                        "body", "empty"),
                Map.of("method", "GET", "path", "/api/requests/guide",
                        "description", "This announcement document. Re-fetch it if anything is unclear.",
                        "body", "empty")));
        guide.put("typicalAgentLoop", List.of(
                "GET /api/requests/next-batch (or GET /api/requests/active) and dispatch the server-selected batch strictly in priority order.",
                "If it is REOPENED, read the appended **Reopened** note in the description first — that is the rework instruction.",
                "POST /{id}/advance to move it to IN_PROGRESS (signals work started).",
                "Implement the change in the repository using the feature breadcrumb to find the code.",
                "POST /{id}/advance with {\"feedback\": \"what changed, where, how to verify\"} to move it to COMPLETED. The feedback is your completion report — it is shown read-only in the UI.",
                "Stop. Only advance to HUMAN_VERIFIED when the human explicitly confirms verification; otherwise the human reopens it (to REOPENED) with a comment."));
        return guide;
    }
}
