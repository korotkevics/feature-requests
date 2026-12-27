package ch.korotkevics.featurerequests.service;

import ch.korotkevics.featurerequests.domain.FeatureRequest;
import ch.korotkevics.featurerequests.domain.FeatureRequest.Status;
import ch.korotkevics.featurerequests.repository.AccuracyRow;
import ch.korotkevics.featurerequests.repository.FeatureRequestRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.messaging.simp.SimpMessagingTemplate;

import java.util.ArrayList;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class FeatureRequestServiceTest {

    @Mock
    private FeatureRequestRepository repository;

    @Mock
    private SimpMessagingTemplate messagingTemplate;

    @Mock
    private ch.korotkevics.featurerequests.repository.FeatureRequestSettingsRepository settingsRepository;

    @Mock
    private org.springframework.transaction.support.TransactionTemplate transactionTemplate;

    private FeatureRequestService service;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        org.mockito.Mockito.lenient().when(transactionTemplate.execute(any())).thenAnswer(inv ->
                ((org.springframework.transaction.support.TransactionCallback<Object>) inv.getArgument(0)).doInTransaction(null));
        service = new FeatureRequestService(repository, messagingTemplate, settingsRepository, transactionTemplate);
    }

    private FeatureRequest existing(Status status, boolean onHold) {
        FeatureRequest r = new FeatureRequest("Overview / P&L Chart", "desc");
        r.setId(1L);
        r.setStatus(status);
        r.setOnHold(onHold);
        return r;
    }

    @Test
    @DisplayName("create rejects blank feature, feature > 500 chars, and project > 100 chars")
    void testCreateValidation() {
        assertThrows(IllegalArgumentException.class, () -> service.create("  ", "d", true, null, null));
        assertThrows(IllegalArgumentException.class, () -> service.create("a".repeat(501), "d", true, null, null));
        assertThrows(IllegalArgumentException.class, () -> service.create("Valid", "d", true, false, "p".repeat(101)));
        verify(repository, never()).save(any());
    }

    @Test
    @DisplayName("updateTexts rejects feature > 500 chars")
    void testUpdateTextsValidation() {
        FeatureRequest r = existing(Status.OPEN, false);
        when(repository.findById(1L)).thenReturn(Optional.of(r));
        assertThrows(IllegalArgumentException.class, () -> service.updateTexts(1L, "a".repeat(501), "d", null, null, null));
        verify(repository, never()).save(any());
    }

    @Test
    @DisplayName("advance walks the full linear flow and guards COMPLETED -> HUMAN_VERIFIED")
    void testAdvanceFlow() {
        FeatureRequest r = existing(Status.OPEN, false);
        when(repository.findById(1L)).thenReturn(Optional.of(r));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        assertEquals(Status.IN_PROGRESS, service.advance(1L, null, null, false).getStatus());
        assertEquals(Status.COMPLETED, service.advance(1L, "Done", null, false).getStatus());
        assertThrows(IllegalStateException.class, () -> service.advance(1L, null, null, false));
        assertEquals(Status.HUMAN_VERIFIED, service.advance(1L, null, "COMPLETED", false).getStatus());
        assertThrows(IllegalStateException.class, () -> service.advance(1L, null, null, true));
    }

    @Test
    @DisplayName("advance refuses on-hold requests and unknown ids")
    void testAdvanceBlocked() {
        when(repository.findById(1L)).thenReturn(Optional.of(existing(Status.OPEN, true)));
        assertThrows(IllegalStateException.class, () -> service.advance(1L, null, null, false));

        when(repository.findById(2L)).thenReturn(Optional.empty());
        assertThrows(NoSuchElementException.class, () -> service.advance(2L, null, null, false));
    }

    @Test
    @DisplayName("reopen moves COMPLETED/VERIFIED to REOPENED at top and appends the comment")
    void testReopen() {
        when(repository.findById(1L)).thenReturn(Optional.of(existing(Status.HUMAN_VERIFIED, false)));
        FeatureRequest other = existing(Status.OPEN, false);
        other.setId(9L);
        other.setPriority(1);
        when(repository.findOrderedByProject(any(), any())).thenReturn(new ArrayList<>(List.of(other)));
        when(repository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));
        FeatureRequest reopened = service.reopen(1L, "still flickers", false);
        assertEquals(Status.REOPENED, reopened.getStatus());
        assertEquals(1, reopened.getPriority());
        assertEquals(2, other.getPriority());
        assertTrue(reopened.getDescription().contains("**Reopened**"));
        assertTrue(reopened.getDescription().contains("still flickers"));

        when(repository.findById(2L)).thenReturn(Optional.of(existing(Status.COMPLETED, false)));
        assertEquals(Status.REOPENED, service.reopen(2L, null, false).getStatus());

        when(repository.findById(3L)).thenReturn(Optional.of(existing(Status.OPEN, false)));
        assertThrows(IllegalStateException.class, () -> service.reopen(3L, "nope", false));
    }

    @Test
    @DisplayName("multiple reopenings preserve the full conversation chronologically")
    void testReopenPreservesChronologicalConversation() {
        FeatureRequest req = existing(Status.IN_PROGRESS, false);
        req.setDescription("Original request");
        when(repository.findById(1L)).thenReturn(Optional.of(req));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(repository.findOrderedByProject(any(), any())).thenReturn(new ArrayList<>());
        when(repository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        // 1st completion
        service.advance(1L, "First completion report", null, false);
        assertEquals("First completion report", req.getCompletionFeedback());

        // 1st reopen: archives first completion before reopen comment, clears completionFeedback
        service.reopen(1L, "First reopen comment", false);
        assertNull(req.getCompletionFeedback());

        // 2nd completion
        service.advance(1L, null, null, false); // REOPENED -> IN_PROGRESS
        service.advance(1L, "Second completion report", null, false);
        assertEquals("Second completion report", req.getCompletionFeedback());

        // 2nd reopen (with blank comment): still archives second completion + reopen marker
        service.reopen(1L, "   ", false);
        assertNull(req.getCompletionFeedback());

        // 3rd completion
        service.advance(1L, null, null, false); // REOPENED -> IN_PROGRESS
        service.advance(1L, "Final completion report", null, false);
        assertEquals("Final completion report", req.getCompletionFeedback());

        String desc = req.getDescription();
        int iOrig = desc.indexOf("Original request");
        int iComp1 = desc.indexOf("First completion report");
        int iReopen1 = desc.indexOf("First reopen comment");
        int iComp2 = desc.indexOf("Second completion report");
        int iLastReopen = desc.lastIndexOf("**Reopened**");

        assertTrue(iOrig >= 0 && iComp1 > iOrig && iReopen1 > iComp1 && iComp2 > iReopen1 && iLastReopen > iComp2,
                "Expected chronological order in description, got:\n" + desc);
    }

    @Test
    @DisplayName("create appends at the bottom, delete closes the gap, reorder rewrites 1..n")
    void testPriority() {
        when(repository.maxPriorityByProject(any(), any())).thenReturn(2);
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        assertEquals(3, service.create("Ideas / Table", "d", true, null, null).getPriority());

        FeatureRequest r1 = existing(Status.OPEN, false);
        r1.setId(1L);
        r1.setPriority(1);
        FeatureRequest r2 = existing(Status.OPEN, false);
        r2.setId(2L);
        r2.setPriority(2);
        FeatureRequest r3 = existing(Status.OPEN, false);
        r3.setId(3L);
        r3.setPriority(3);
        when(repository.findAllById(List.of(3L, 1L, 2L))).thenReturn(List.of(r3, r1, r2));
        when(repository.findOrderedByProject(any(), any())).thenReturn(new ArrayList<>(List.of(r1, r2, r3)));
        when(repository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));
        service.reorder(List.of(3L, 1L, 2L));
        assertEquals(1, r3.getPriority());
        assertEquals(2, r1.getPriority());
        assertEquals(3, r2.getPriority());
        when(repository.findAllById(List.of(1L, 2L))).thenReturn(List.of(r1, r2));
        assertThrows(IllegalArgumentException.class, () -> service.reorder(List.of(1L, 2L)));
        when(repository.findAllById(List.of(1L, 2L, 99L))).thenReturn(List.of(r1, r2));
        assertThrows(IllegalArgumentException.class, () -> service.reorder(List.of(1L, 2L, 99L)));

        // Simulate the post-delete world: the deleted row is gone, gap must close.
        when(repository.findOrderedByProject(any(), any())).thenReturn(new ArrayList<>(List.of(r1, r3)));
        when(repository.findById(2L)).thenReturn(Optional.of(r2));
        service.delete(2L);
        verify(repository).deleteById(2L);
        assertEquals(1, r1.getPriority());
        assertEquals(2, r3.getPriority());
    }

    @Test
    @DisplayName("move nudges one active row up/down/top/bottom and renumbers 1..n")
    void testMove() {
        // The service copies the ordered list but mutates the same row objects,
        // so priorities asserted on `current` reflect the persisted order.
        when(repository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));
        java.util.function.Supplier<List<FeatureRequest>> rows = () -> {
            List<FeatureRequest> list = new ArrayList<>();
            for (long i = 1; i <= 3; i++) {
                FeatureRequest r = existing(Status.OPEN, false);
                r.setId(i);
                r.setPriority((int) i);
                list.add(r);
            }
            return list;
        };

        // Up swaps row 2 above row 1: priorities become 2,1,3 in id order.
        List<FeatureRequest> current = rows.get();
        when(repository.findOrderedByProject(any(), any())).thenReturn(current);
        when(repository.findById(2L)).thenReturn(Optional.of(current.get(1)));
        assertEquals(2L, service.move(2L, "up").getId());
        assertEquals(List.of(2, 1, 3), current.stream().map(FeatureRequest::getPriority).toList());

        // Down from the top moves it one slot lower.
        current = rows.get();
        when(repository.findOrderedByProject(any(), any())).thenReturn(current);
        when(repository.findById(1L)).thenReturn(Optional.of(current.get(0)));
        service.move(1L, "down");
        assertEquals(List.of(2, 1, 3), current.stream().map(FeatureRequest::getPriority).toList());

        // Edges are no-ops that still renumber 1..n.
        current = rows.get();
        when(repository.findOrderedByProject(any(), any())).thenReturn(current);
        when(repository.findById(1L)).thenReturn(Optional.of(current.get(0)));
        service.move(1L, "up");
        assertEquals(List.of(1, 2, 3), current.stream().map(FeatureRequest::getPriority).toList());
        current = rows.get();
        when(repository.findOrderedByProject(any(), any())).thenReturn(current);
        when(repository.findById(3L)).thenReturn(Optional.of(current.get(2)));
        service.move(3L, "down");
        assertEquals(List.of(1, 2, 3), current.stream().map(FeatureRequest::getPriority).toList());

        // Top jumps row 3 above everything; bottom drops row 1 below everything.
        current = rows.get();
        when(repository.findOrderedByProject(any(), any())).thenReturn(current);
        when(repository.findById(3L)).thenReturn(Optional.of(current.get(2)));
        service.move(3L, "top");
        assertEquals(List.of(2, 3, 1), current.stream().map(FeatureRequest::getPriority).toList());
        current = rows.get();
        when(repository.findOrderedByProject(any(), any())).thenReturn(current);
        when(repository.findById(1L)).thenReturn(Optional.of(current.get(0)));
        service.move(1L, "bottom");
        assertEquals(List.of(3, 1, 2), current.stream().map(FeatureRequest::getPriority).toList());

        // Unknown direction is rejected; non-active rows cannot be prioritized.
        assertThrows(IllegalArgumentException.class, () -> service.move(1L, "sideways"));
        assertThrows(IllegalArgumentException.class, () -> service.move(1L, null));
        when(repository.findById(7L)).thenReturn(Optional.of(existing(Status.COMPLETED, false)));
        assertThrows(IllegalStateException.class, () -> service.move(7L, "up"));
        when(repository.findById(9L)).thenReturn(Optional.empty());
        assertThrows(NoSuchElementException.class, () -> service.move(9L, "up"));
    }

    @Test
    @DisplayName("every mutation is live-cast as a lightweight payload on the requests topic")
    void testBroadcast() {
        FeatureRequest r = existing(Status.OPEN, false);
        r.setDescription("![img](data:image/png;base64," + "A".repeat(600_000) + ")");
        when(repository.findById(1L)).thenReturn(Optional.of(r));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(repository.maxPriorityByProject(any(), any())).thenReturn(0);

        service.create("Ideas / Table", "d", true, null, null);
        verify(messagingTemplate)
                .convertAndSend(FeatureRequestService.REQUESTS_TOPIC, java.util.Map.of("updated", true));

        service.advance(1L, null, null, false);
        service.setOnHold(1L, true);
        verify(messagingTemplate, times(2))
                .convertAndSend(FeatureRequestService.REQUESTS_TOPIC, java.util.Map.of("id", 1L));
        verify(messagingTemplate, never())
                .convertAndSend(eq(FeatureRequestService.REQUESTS_TOPIC), any(FeatureRequest.class));

        when(repository.findOrderedByProject(any(), any())).thenReturn(new ArrayList<>());
        service.delete(1L);
        verify(messagingTemplate)
                .convertAndSend(FeatureRequestService.REQUESTS_TOPIC, java.util.Map.of("deletedId", 1L));
    }

    @Test
    @DisplayName("active page slices the priority-ordered list; completed page delegates")
    void testPages() {
        List<FeatureRequest> rows = new ArrayList<>();
        for (long i = 1; i <= 12; i++) {
            FeatureRequest r = existing(Status.OPEN, false);
            r.setId(i);
            r.setPriority((int) i);
            rows.add(r);
        }
        when(repository.findOrdered(any())).thenReturn(rows);
        var firstPage = service.activePage(0, 10, null, null, null, null);
        assertEquals(12, firstPage.getTotalElements());
        assertEquals(2, firstPage.getTotalPages());
        assertEquals(10, firstPage.getContent().size());
        assertEquals(1L, firstPage.getContent().get(0).getId());
        assertEquals(2, service.activePage(1, 10, null, null, null, null).getContent().size());

        when(repository.findByStatusIn(any(), any(org.springframework.data.domain.Pageable.class)))
                .thenReturn(org.springframework.data.domain.Page.empty());
        var stagedPage = service.stagedPage(0, 10, null, null, null, null, null);
        assertNotNull(stagedPage);
        verify(repository).findByStatusIn(
                eq(FeatureRequestService.STAGED_STATUSES), any(org.springframework.data.domain.Pageable.class));

        var donePage = service.completedPage(1, 10, null, null, null, null, null);
        assertNotNull(donePage);
        verify(repository).findByStatusIn(
                eq(FeatureRequestService.DONE_STATUSES), any(org.springframework.data.domain.Pageable.class));
    }

    @Test
    @DisplayName("advance records feedback only when landing on COMPLETED")
    void testCompletionFeedback() {
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        // Feedback on the completing step is stored as read-only feedback.
        when(repository.findById(1L)).thenReturn(Optional.of(existing(Status.IN_PROGRESS, false)));
        FeatureRequest done = service.advance(1L, "Added the toggle in `MetricsPage`; verify via the preview.", null, false);
        assertEquals(Status.COMPLETED, done.getStatus());
        assertEquals("Added the toggle in `MetricsPage`; verify via the preview.", done.getCompletionFeedback());

        // Blank or null feedback when completing is rejected.
        when(repository.findById(2L)).thenReturn(Optional.of(existing(Status.IN_PROGRESS, false)));
        assertThrows(IllegalArgumentException.class, () -> service.advance(2L, "   ", null, false));
        assertThrows(IllegalArgumentException.class, () -> service.advance(2L, null, null, false));

        // Feedback on a non-completing step is ignored.
        when(repository.findById(3L)).thenReturn(Optional.of(existing(Status.OPEN, false)));
        FeatureRequest started = service.advance(3L, "not done yet", null, false);
        assertEquals(Status.IN_PROGRESS, started.getStatus());
        assertNull(started.getCompletionFeedback());

        // Re-completing after a reopen replaces the previous report.
        FeatureRequest rework = existing(Status.IN_PROGRESS, false);
        rework.setCompletionFeedback("first attempt");
        when(repository.findById(4L)).thenReturn(Optional.of(rework));
        assertEquals("second attempt", service.advance(4L, "second attempt", null, false).getCompletionFeedback());

        // Text edits never touch the agent's feedback.
        when(repository.findById(5L)).thenReturn(Optional.of(rework));
        assertEquals("second attempt", service.updateTexts(5L, "Metrics / Portfolio", "new desc", null, null, null).getCompletionFeedback());
    }

    @Test
    @DisplayName("advance moves REOPENED back to IN_PROGRESS")
    void testAdvanceReopened() {
        when(repository.findById(1L)).thenReturn(Optional.of(existing(Status.REOPENED, false)));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        assertEquals(Status.IN_PROGRESS, service.advance(1L, null, null, false).getStatus());
    }

    @Test
    @DisplayName("hold toggle is stored and refused once verified")
    void testHold() {
        when(repository.findById(1L)).thenReturn(Optional.of(existing(Status.OPEN, false)));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        assertTrue(service.setOnHold(1L, true).isOnHold());
        assertFalse(service.setOnHold(1L, false).isOnHold());

        when(repository.findById(4L)).thenReturn(Optional.of(existing(Status.HUMAN_VERIFIED, false)));
        assertThrows(IllegalStateException.class, () -> service.setOnHold(4L, true));
    }

    @Test
    @DisplayName("delete removes existing and 404s on missing")
    void testDelete() {
        FeatureRequest req1 = existing(Status.OPEN, false);
        req1.setId(1L);
        when(repository.findById(1L)).thenReturn(Optional.of(req1));
        when(repository.findOrderedByProject(any(), any())).thenReturn(new ArrayList<>());
        service.delete(1L);
        verify(repository).deleteById(1L);

        when(repository.findById(9L)).thenReturn(Optional.empty());
        assertThrows(NoSuchElementException.class, () -> service.delete(9L));
    }

    @Test
    @DisplayName("per-column fuzzy search: substring, case-insensitive, token order-free, typo-tolerant")
    void testFuzzySearch() {
        FeatureRequest r1 = existing(Status.OPEN, false);
        r1.setId(1L);
        r1.setFeature("Overview / P&L Chart");
        r1.setDescription("Add a 5y toggle");
        FeatureRequest r2 = existing(Status.OPEN, false);
        r2.setId(2L);
        r2.setFeature("Metrics / Portfolio");
        r2.setDescription("Fix the flicker");
        when(repository.findOrdered(any())).thenReturn(new ArrayList<>(List.of(r1, r2)));

        // Substring, case-insensitive, on the feature column only.
        assertEquals(1, service.activePage(0, 10, "chart", null, null, null).getTotalElements());
        assertEquals(1L, service.activePage(0, 10, "CHART", null, null, null).getContent().get(0).getId());
        // A feature hit does NOT leak into the description column and vice versa.
        assertEquals(0, service.activePage(0, 10, null, "chart", null, null).getTotalElements());
        assertEquals(1, service.activePage(0, 10, null, "toggle", null, null).getTotalElements());
        assertEquals(0, service.activePage(0, 10, "toggle", null, null, null).getTotalElements());
        // Tokens in any order within one column.
        assertEquals(1, service.activePage(0, 10, "chart overview", null, null, null).getTotalElements());
        // Typo tolerance (toggle ~ toggel, distance 2 for 6+ char tokens).
        assertEquals(1, service.activePage(0, 10, null, "toggel", null, null).getTotalElements());
        // Short tokens still require exact substring (no fuzzy guess).
        assertEquals(0, service.activePage(0, 10, "zx", null, null, null).getTotalElements());
        // Blank queries return everything; columns AND-combine.
        assertEquals(2, service.activePage(0, 10, "  ", null, null, null).getTotalElements());
        assertEquals(1, service.activePage(0, 10, "chart", "toggle", null, null).getTotalElements());
        assertEquals(0, service.activePage(0, 10, "chart", "flicker", null, null).getTotalElements());
        // Status filter narrows; unknown status returns empty page.
        assertEquals(0, service.activePage(0, 10, null, null, "IN_PROGRESS", null).getTotalElements());
        assertEquals(0, service.activePage(0, 10, null, null, "bogus", null).getTotalElements());
    }

    @Test
    @DisplayName("matchesFuzzyField strips inline data:image URLs before tokenizing")
    void testFuzzySearchStripsDataImageUrls() {
        String withImage = "Fix chart alignment ![screenshot](data:image/png;base64,ivborw0kggoaaaansuheugxyzabc) please";
        assertTrue(FeatureRequestService.matchesFuzzyField(withImage, List.of("chart", "alignmnt")));
        assertFalse(FeatureRequestService.matchesFuzzyField(withImage, List.of("ivborw0kggo")));
        assertFalse(FeatureRequestService.matchesFuzzyField(withImage, List.of("base64")));
        assertFalse(FeatureRequestService.matchesFuzzyField(withImage, List.of("xyzabc")));
    }

    @Test
    @DisplayName("completed search covers its own feedback column and status filter")
    void testCompletedSearch() {
        FeatureRequest r1 = existing(Status.COMPLETED, false);
        r1.setId(1L);
        r1.setFeature("Metrics / Portfolio");
        r1.setDescription("Add toggle");
        r1.setCompletionFeedback("Wired the 5y toggle in MetricsPage");
        FeatureRequest r2 = existing(Status.HUMAN_VERIFIED, false);
        r2.setId(2L);
        r2.setFeature("Other / Page");
        r2.setDescription("Unrelated");
        when(repository.findByStatusIn(any(), any(org.springframework.data.domain.Sort.class)))
                .thenReturn(new ArrayList<>(List.of(r1, r2)));
        when(repository.findByStatusIn(eq(List.of(Status.HUMAN_VERIFIED)), any(org.springframework.data.domain.Pageable.class)))
                .thenReturn(new org.springframework.data.domain.PageImpl<>(List.of(r1)));

        // Feedback-only hit; feedback text does NOT match the description column.
        var found = service.completedPage(0, 10, null, null, "wired", null, null);
        assertEquals(1, found.getTotalElements());
        assertEquals(1L, found.getContent().get(0).getId());
        assertEquals(0, service.completedPage(0, 10, null, "wired", null, null, null).getTotalElements());
        // Status filter.
        assertEquals(1, service.completedPage(0, 10, null, null, null, "HUMAN_VERIFIED", null).getTotalElements());
        // Search + status combine.
        assertEquals(0, service.completedPage(0, 10, null, null, "wired", "HUMAN_VERIFIED", null).getTotalElements());
        // Search spans all rows before paging (total still counts every page).
        assertEquals(1, service.completedPage(0, 1, null, null, "wired", null, null).getTotalElements());
    }

    @Test
    @DisplayName("list delegates to most-recently-updated query")
    void testList() {
        service.listAll(null);
        verify(repository).findAllByOrderByUpdatedAtDesc();
    }

    @Test
    @DisplayName("updateTexts patches fields")
    void testUpdateTexts() {
        FeatureRequest r = existing(Status.OPEN, false);
        when(repository.findById(1L)).thenReturn(Optional.of(r));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        FeatureRequest updated = service.updateTexts(1L, "Ideas / Table", "new **md**", null, null, null);
        assertEquals("Ideas / Table", updated.getFeature());
        assertEquals("new **md**", updated.getDescription());

        ArgumentCaptor<FeatureRequest> captor = ArgumentCaptor.forClass(FeatureRequest.class);
        verify(repository, atLeastOnce()).save(captor.capture());
        assertEquals("Ideas / Table", captor.getValue().getFeature());
    }

    @Test
    @DisplayName("uuid is assigned on create, unique, immutable across lifecycle, and backfilled when missing")
    void testUuidLifecycleAndBackfill() {
        when(repository.maxPriorityByProject(any(), any())).thenReturn(0);
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        FeatureRequest first = service.create("Feature / One", "d1", true, null, null);
        FeatureRequest second = service.create("Feature / Two", "d2", true, null, null);
        assertNotNull(first.getUuid());
        assertNotNull(second.getUuid());
        assertNotEquals(first.getUuid(), second.getUuid());

        java.util.UUID originalUuid = first.getUuid();
        first.setId(1L);
        when(repository.findById(1L)).thenReturn(Optional.of(first));
        when(repository.findAllById(List.of(1L))).thenReturn(List.of(first));
        when(repository.findOrderedByProject(any(), any())).thenReturn(new ArrayList<>(List.of(first)));
        when(repository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        service.updateTexts(1L, "Feature / Updated", "d1-new", null, null, null);
        service.advance(1L, null, null, false); // OPEN -> IN_PROGRESS
        service.advance(1L, "done", null, false); // IN_PROGRESS -> COMPLETED
        service.reopen(1L, "rework", false); // COMPLETED -> REOPENED
        service.move(1L, "top");
        service.reorder(List.of(1L));
        assertEquals(originalUuid, first.getUuid());

        when(repository.findIdsWithoutUuid()).thenReturn(List.of(10L, 11L));
        service.backfillMissingUuids();
        ArgumentCaptor<java.util.UUID> uuidCaptor = ArgumentCaptor.forClass(java.util.UUID.class);
        verify(repository).backfillUuid(eq(10L), uuidCaptor.capture());
        verify(repository).backfillUuid(eq(11L), uuidCaptor.capture());
        assertEquals(2, uuidCaptor.getAllValues().size());
        assertNotNull(uuidCaptor.getAllValues().get(0));
        assertNotNull(uuidCaptor.getAllValues().get(1));
        assertNotEquals(uuidCaptor.getAllValues().get(0), uuidCaptor.getAllValues().get(1));
    }

    @Test
    @DisplayName("getAccuracy returns day-by-day completed counts including reopened items with everCompleted")
    void testDailyCompletedCounts() {
        var day1Done = new AccuracyRow(1L, Status.COMPLETED, true, 0,
                java.time.LocalDateTime.of(2026, 11, 13, 10, 0),
                java.time.LocalDateTime.of(2026, 11, 13, 14, 0),
                java.time.LocalDateTime.of(2026, 11, 13, 14, 0));

        var day1Reopened = new AccuracyRow(2L, Status.REOPENED, true, 1,
                java.time.LocalDateTime.of(2026, 11, 13, 11, 0),
                java.time.LocalDateTime.of(2026, 11, 13, 18, 30),
                java.time.LocalDateTime.of(2026, 11, 13, 18, 30));

        var day2Verified = new AccuracyRow(3L, Status.HUMAN_VERIFIED, true, 0,
                java.time.LocalDateTime.of(2026, 11, 14, 9, 0),
                java.time.LocalDateTime.of(2026, 11, 14, 10, 15),
                java.time.LocalDateTime.of(2026, 11, 14, 10, 15));

        // Repository WHERE clause already excludes OPEN rows with everCompleted=false and reopenCount=0.
        when(repository.findAccuracyRows(FeatureRequestService.ACCURACY_TRACKED_STATUSES))
                .thenReturn(List.of(day1Done, day1Reopened, day2Verified));

        var acc = service.getAccuracy();
        verify(repository, never()).findAll();
        assertEquals(3L, acc.get("totalCompleted"));
        assertEquals(1L, acc.get("totalReopens"));

        @SuppressWarnings("unchecked")
        List< java.util.Map<String, Object>> daily = (List<java.util.Map<String, Object>>) acc.get("dailyCompleted");
        assertNotNull(daily);
        assertEquals(2, daily.size());
        assertEquals("2026-11-14", daily.get(0).get("date"));
        assertEquals(1L, daily.get(0).get("count"));
        assertEquals("2026-11-13", daily.get(1).get("date"));
        assertEquals(2L, daily.get(1).get("count"));
    }

    @Test
    @DisplayName("getAccuracy(project) delegates to normalized project projection query")
    void testGetAccuracyByProjectUsesProjectionQuery() {
        var row = new AccuracyRow(10L, Status.HUMAN_VERIFIED, true, 0,
                java.time.LocalDateTime.of(2026, 11, 15, 9, 0),
                java.time.LocalDateTime.of(2026, 11, 15, 10, 0),
                java.time.LocalDateTime.of(2026, 11, 15, 10, 0));
        when(repository.findAccuracyRowsByProject("alpha", FeatureRequestService.ACCURACY_TRACKED_STATUSES))
                .thenReturn(List.of(row));

        var acc = service.getAccuracy(" Alpha ");
        verify(repository).findAccuracyRowsByProject("alpha", FeatureRequestService.ACCURACY_TRACKED_STATUSES);
        verify(repository, never()).findAll();
        assertEquals(1L, acc.get("totalCompleted"));
        assertEquals(100.0, acc.get("accuracyPct"));
    }

    @Test
    void nextDispatchBatchRespectsPriorityOrderAndSameScopeCollision() {
        var settingsRepo = mock(ch.korotkevics.featurerequests.repository.FeatureRequestSettingsRepository.class);
        when(settingsRepo.findById(1L))
                .thenReturn(Optional.of(new ch.korotkevics.featurerequests.domain.FeatureRequestSettings(2)));
        var svc = new FeatureRequestService(repository, messagingTemplate, settingsRepo, transactionTemplate);

        FeatureRequest r1 = existing(Status.OPEN, false);
        r1.setId(10L);
        r1.setPriority(1);
        r1.setFeature("Research / Prompts");

        FeatureRequest r2 = existing(Status.OPEN, false);
        r2.setId(11L);
        r2.setPriority(2);
        r2.setFeature("Research / Tabs");

        FeatureRequest r3 = existing(Status.OPEN, false);
        r3.setId(12L);
        r3.setPriority(3);
        r3.setFeature("Ideas");

        when(repository.findOrdered(any())).thenReturn(List.of(r1, r2, r3));

        var batch = svc.getNextDispatchBatch(null);
        @SuppressWarnings("unchecked")
        List<FeatureRequest> selected = (List<FeatureRequest>) batch.get("selected");
        @SuppressWarnings("unchecked")
        List<java.util.Map<String, Object>> deferred = (List<java.util.Map<String, Object>>) batch.get("deferred");

        assertEquals(2, selected.size());
        assertEquals(10L, selected.get(0).getId());
        assertEquals(12L, selected.get(1).getId());
        assertEquals(1, deferred.size());
        assertEquals(11L, deferred.get(0).get("id"));
    }

    @Test
    void nextDispatchBatchStopsAtNonParallelizableBarrier() {
        var settingsRepo = mock(ch.korotkevics.featurerequests.repository.FeatureRequestSettingsRepository.class);
        when(settingsRepo.findById(1L))
                .thenReturn(Optional.of(new ch.korotkevics.featurerequests.domain.FeatureRequestSettings(3)));
        var svc = new FeatureRequestService(repository, messagingTemplate, settingsRepo, transactionTemplate);

        FeatureRequest r1 = existing(Status.OPEN, false);
        r1.setId(20L);
        r1.setPriority(1);
        r1.setFeature("General");
        r1.setParallelizable(false);

        FeatureRequest r2 = existing(Status.OPEN, false);
        r2.setId(21L);
        r2.setPriority(2);
        r2.setFeature("Ideas");

        when(repository.findOrdered(any())).thenReturn(List.of(r1, r2));

        var batch = svc.getNextDispatchBatch(null);
        @SuppressWarnings("unchecked")
        List<FeatureRequest> selected = (List<FeatureRequest>) batch.get("selected");
        assertEquals(1, selected.size());
        assertEquals(20L, selected.get(0).getId());
    }

    @Test
    void timeoutDefaultsTo180AndHotReloadExpiresStaleInProgressRequests() {
        var settingsRepo = mock(ch.korotkevics.featurerequests.repository.FeatureRequestSettingsRepository.class);
        when(settingsRepo.findById(1L)).thenReturn(Optional.empty());
        var svc = new FeatureRequestService(repository, messagingTemplate, settingsRepo, transactionTemplate);

        assertEquals(180, svc.getSettings().get("timeoutMinutes"));

        FeatureRequest stale = existing(Status.IN_PROGRESS, false);
        stale.setId(30L);
        org.springframework.test.util.ReflectionTestUtils.setField(
                stale, "updatedAt", java.time.LocalDateTime.now().minusMinutes(45));
        when(repository.findOrdered(List.of(Status.IN_PROGRESS))).thenReturn(List.of(stale));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        var updated = svc.updateSettings(null, 30, null, null);
        assertEquals(30, updated.get("timeoutMinutes"));
        assertEquals(Status.TIMED_OUT, stale.getStatus());
    }

    @Test
    void broadcastInsideTransactionWaitsForCommit() {
        var settingsRepo = mock(ch.korotkevics.featurerequests.repository.FeatureRequestSettingsRepository.class);
        var svc = new FeatureRequestService(repository, messagingTemplate, settingsRepo, transactionTemplate);
        FeatureRequest r = existing(Status.OPEN, false);
        r.setId(70L);
        when(repository.findById(70L)).thenReturn(Optional.of(r));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        org.springframework.transaction.support.TransactionSynchronizationManager.initSynchronization();
        try {
            svc.advance(70L, null, null, false);
            verify(messagingTemplate, never()).convertAndSend(anyString(), any(Object.class));
            org.springframework.transaction.support.TransactionSynchronizationManager.getSynchronizations()
                    .forEach(s -> s.afterCommit());
            verify(messagingTemplate).convertAndSend(anyString(), any(Object.class));
        } finally {
            org.springframework.transaction.support.TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    void noPenaltyToggleIgnoredUnlessReopened() {
        var settingsRepo = mock(ch.korotkevics.featurerequests.repository.FeatureRequestSettingsRepository.class);
        var svc = new FeatureRequestService(repository, messagingTemplate, settingsRepo, transactionTemplate);
        FeatureRequest r = existing(Status.COMPLETED, false);
        r.setId(71L);
        when(repository.findById(71L)).thenReturn(Optional.of(r));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        svc.updateTexts(71L, null, null, null, null, true);
        svc.updateTexts(71L, null, null, null, null, false);
        assertEquals(0, r.getReopenCount());
    }

    @Test
    void unknownStatusFilterReturnsNothing() {
        assertEquals(0, service.activePage(0, 10, null, null, "OPN", null).getTotalElements());
        assertEquals(0, service.completedPage(0, 10, null, null, null, "OPN", null).getTotalElements());
    }

    @Test
    void renumberingDoesNotResetTimeoutClock() {
        var settingsRepo = mock(ch.korotkevics.featurerequests.repository.FeatureRequestSettingsRepository.class);
        var svc = new FeatureRequestService(repository, messagingTemplate, settingsRepo, transactionTemplate);

        FeatureRequest stuck = existing(Status.IN_PROGRESS, false);
        stuck.setId(31L);
        stuck.setStartedAt(java.time.LocalDateTime.now().minusMinutes(200));
        org.springframework.test.util.ReflectionTestUtils.setField(
                stuck, "updatedAt", java.time.LocalDateTime.now());
        when(repository.findOrdered(List.of(Status.IN_PROGRESS))).thenReturn(List.of(stuck));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        assertEquals(1, svc.expireTimedOutRequests(180));
        assertEquals(Status.TIMED_OUT, stuck.getStatus());
    }

    @Test
    void nextDispatchBatchPrioritizesTimedOutFirstAndAdvanceResumesIt() {
        var settingsRepo = mock(ch.korotkevics.featurerequests.repository.FeatureRequestSettingsRepository.class);
        when(settingsRepo.findById(1L))
                .thenReturn(Optional.of(new ch.korotkevics.featurerequests.domain.FeatureRequestSettings(1, 180)));
        var svc = new FeatureRequestService(repository, messagingTemplate, settingsRepo, transactionTemplate);

        FeatureRequest openFirst = existing(Status.OPEN, false);
        openFirst.setId(40L);
        openFirst.setPriority(1);
        openFirst.setFeature("Ideas");

        FeatureRequest timedOutLater = existing(Status.TIMED_OUT, false);
        timedOutLater.setId(41L);
        timedOutLater.setPriority(5);
        timedOutLater.setFeature("Metrics");

        when(repository.findOrdered(List.of(Status.IN_PROGRESS))).thenReturn(List.of());
        when(repository.findOrdered(FeatureRequestService.ACTIVE_STATUSES)).thenReturn(List.of(openFirst, timedOutLater));

        var batch = svc.getNextDispatchBatch(null);
        @SuppressWarnings("unchecked")
        List<FeatureRequest> selected = (List<FeatureRequest>) batch.get("selected");
        assertEquals(1, selected.size());
        assertEquals(41L, selected.get(0).getId());

        when(repository.findById(41L)).thenReturn(Optional.of(timedOutLater));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        FeatureRequest resumed = svc.advance(41L, null, null, false);
        assertEquals(Status.IN_PROGRESS, resumed.getStatus());
    }

    @Test
    void reopenToBottomMovesReopenedRequestToEndOfActivePriority() {
        var settingsRepo = mock(ch.korotkevics.featurerequests.repository.FeatureRequestSettingsRepository.class);
        when(settingsRepo.findById(1L))
                .thenReturn(Optional.of(new ch.korotkevics.featurerequests.domain.FeatureRequestSettings(1, 180, true)));
        var svc = new FeatureRequestService(repository, messagingTemplate, settingsRepo, transactionTemplate);

        FeatureRequest active1 = existing(Status.OPEN, false);
        active1.setId(50L);
        active1.setPriority(1);

        FeatureRequest completed = existing(Status.COMPLETED, false);
        completed.setId(51L);

        when(repository.findById(51L)).thenReturn(Optional.of(completed));
        when(repository.findOrderedByProject(any(), eq(FeatureRequestService.ACTIVE_STATUSES))).thenReturn(List.of(active1));
        when(repository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        FeatureRequest reopened = svc.reopen(51L, "Try again", false);
        assertEquals(Status.REOPENED, reopened.getStatus());
        assertEquals(2, reopened.getPriority());
        assertEquals(1, active1.getPriority());
    }

    @Test
    @DisplayName("straightToCompleted skips COMPLETED (Staged) and goes straight to HUMAN_VERIFIED, and can still be reopened")
    void straightToCompletedSkipsStagedAndCanReopen() {
        FeatureRequest req = existing(Status.IN_PROGRESS, false);
        req.setId(60L);
        req.setStraightToCompleted(true);

        when(repository.findById(60L)).thenReturn(Optional.of(req));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(repository.findOrderedByProject(any(), eq(FeatureRequestService.ACTIVE_STATUSES))).thenReturn(List.of());
        when(repository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        FeatureRequest done = service.advance(60L, "Straight to completed report", null, false);
        assertEquals(Status.HUMAN_VERIFIED, done.getStatus());
        assertTrue(done.isEverCompleted());
        assertNotNull(done.getCompletedAt());
        assertEquals("Straight to completed report", done.getCompletionFeedback());

        FeatureRequest reopened = service.reopen(60L, "Need a tweak", false);
        assertEquals(Status.REOPENED, reopened.getStatus());
        assertEquals(1, reopened.getReopenCount());
        assertTrue(reopened.getDescription().contains("Need a tweak"));
    }

    @Test
    @DisplayName("create and updateTexts persist straightToCompleted (defaulting to false)")
    void createAndUpdateStraightToCompleted() {
        when(repository.maxPriorityByProject(any(), any())).thenReturn(0);
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        FeatureRequest def = service.create("Default / Feature", "desc", true, null, null);
        assertFalse(def.isStraightToCompleted());

        FeatureRequest direct = service.create("Direct / Feature", "desc", true, true, null);
        assertTrue(direct.isStraightToCompleted());

        direct.setId(61L);
        when(repository.findById(61L)).thenReturn(Optional.of(direct));
        FeatureRequest updated = service.updateTexts(61L, null, null, null, false, null);
        assertFalse(updated.isStraightToCompleted());
    }

    @Test
    @DisplayName("reopened request penalty checkbox can be edited while active and adjusts reopenCount")
    void editPenaltyOnActiveReopenedRequest() {
        FeatureRequest req = existing(Status.COMPLETED, false);
        req.setId(70L);
        when(repository.findById(70L)).thenReturn(Optional.of(req));
        when(repository.findOrderedByProject(any(), eq(FeatureRequestService.ACTIVE_STATUSES))).thenReturn(List.of());
        when(repository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        // Reopen with penalty (default noPenalty = false) -> reopenCount = 1, lastReopenNoPenalty = false
        FeatureRequest reopened = service.reopen(70L, "Fix alignment", false);
        assertEquals(1, reopened.getReopenCount());
        assertFalse(reopened.isLastReopenNoPenalty());

        // Toggle Don't Count for a penalty ON while active -> reopenCount = 0, lastReopenNoPenalty = true
        FeatureRequest waived = service.updateTexts(70L, null, null, null, null, true);
        assertEquals(0, waived.getReopenCount());
        assertTrue(waived.isLastReopenNoPenalty());

        // Toggle Don't Count for a penalty OFF while active -> reopenCount = 1, lastReopenNoPenalty = false
        FeatureRequest counted = service.updateTexts(70L, null, null, null, null, false);
        assertEquals(1, counted.getReopenCount());
        assertFalse(counted.isLastReopenNoPenalty());
    }

    @Test
    @DisplayName("lastSubTab defaults to active, persists valid values, and ignores invalid values")
    void persistsLastSubTabInSettings() {
        var settingsRepo = mock(ch.korotkevics.featurerequests.repository.FeatureRequestSettingsRepository.class);
        var stored = new ch.korotkevics.featurerequests.domain.FeatureRequestSettings(1, 180, false);
        when(settingsRepo.findById(1L)).thenReturn(Optional.of(stored));
        when(settingsRepo.save(any())).thenAnswer(inv -> inv.getArgument(0));
        var svc = new FeatureRequestService(repository, messagingTemplate, settingsRepo, transactionTemplate);

        assertEquals("active", svc.getSettings().get("lastSubTab"));

        var updated = svc.updateSettings(null, null, null, "Staged");
        assertEquals("staged", updated.get("lastSubTab"));
        assertEquals("staged", stored.getLastSubTab());

        var afterInvalid = svc.updateSettings(null, null, null, "bogus");
        assertEquals("staged", afterInvalid.get("lastSubTab"));
        assertEquals("staged", stored.getLastSubTab());
    }

    @Test
    @DisplayName("project tag: defaults to 'default', filters active/staged/completed/nextBatch, and lists distinct projects")
    void projectTaggingAndFiltering() {
        when(repository.maxPriorityByProject(any(), any())).thenReturn(0);
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        FeatureRequest defaultReq = service.create("App / Home", "desc", true, false, null);
        assertEquals("default", defaultReq.getProject());

        FeatureRequest appAReq = service.create("App / Chart", "desc", true, false, "alpha");
        appAReq.setId(1L);
        FeatureRequest appBReq = service.create("App / Billing", "desc", true, false, "beta");
        appBReq.setId(2L);

        when(repository.findOrderedByProject("alpha", FeatureRequestService.ACTIVE_STATUSES)).thenReturn(List.of(appAReq));
        var activeAlpha = service.activePage(0, 10, null, null, null, "alpha");
        assertEquals(1, activeAlpha.getTotalElements());
        assertEquals("alpha", activeAlpha.getContent().get(0).getProject());

        when(repository.findOrdered(List.of(Status.IN_PROGRESS))).thenReturn(List.of());
        when(repository.findOrderedByProject("beta", FeatureRequestService.ACTIVE_STATUSES)).thenReturn(List.of(appBReq));
        var batchBeta = service.getNextDispatchBatch("BETA");
        @SuppressWarnings("unchecked")
        List<FeatureRequest> selected = (List<FeatureRequest>) batchBeta.get("selected");
        assertEquals(1, selected.size());
        assertEquals("beta", selected.get(0).getProject());

        when(repository.findDistinctProjects()).thenReturn(List.of("alpha", "beta"));
        assertEquals(List.of("alpha", "beta"), service.distinctProjects());
    }

    @Test
    @DisplayName("advance guards expectedStatus mismatch, requires explicit verify for COMPLETED -> HUMAN_VERIFIED, and renumbers active requests")
    void advanceGuardsAndRenumbersActive() {
        FeatureRequest r1 = existing(Status.IN_PROGRESS, false);
        r1.setId(1L);
        r1.setProject("Alpha");
        r1.setPriority(1);

        FeatureRequest r2 = existing(Status.OPEN, false);
        r2.setId(2L);
        r2.setProject("alpha");
        r2.setPriority(2);

        when(repository.findById(1L)).thenReturn(Optional.of(r1));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(repository.findOrderedByProject("alpha", FeatureRequestService.ACTIVE_STATUSES)).thenReturn(List.of(r2));
        when(repository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        // Mismatched or invalid expectedStatus
        assertThrows(IllegalStateException.class, () -> service.advance(1L, "Done", "OPEN", false));
        assertThrows(IllegalArgumentException.class, () -> service.advance(1L, "Done", "BOGUS", false));

        // Matching expectedStatus succeeds and renumbers remaining active item r2 -> priority 1
        FeatureRequest completed = service.advance(1L, "Done", "in_progress", false);
        assertEquals(Status.COMPLETED, completed.getStatus());
        assertEquals(1, r2.getPriority());

        // COMPLETED -> HUMAN_VERIFIED requires verify=true or expectedStatus=COMPLETED
        assertThrows(IllegalStateException.class, () -> service.advance(1L, null, null, false));
        FeatureRequest verified = service.advance(1L, null, null, true);
        assertEquals(Status.HUMAN_VERIFIED, verified.getStatus());
    }

    @Test
    @DisplayName("reorder supports multi-project ids, grouping and renumbering 1..n per project")
    void reorderMultiProject() {
        FeatureRequest a1 = existing(Status.OPEN, false);
        a1.setId(1L);
        a1.setProject("Alpha");
        a1.setPriority(1);

        FeatureRequest a2 = existing(Status.OPEN, false);
        a2.setId(2L);
        a2.setProject("alpha");
        a2.setPriority(2);

        FeatureRequest b1 = existing(Status.OPEN, false);
        b1.setId(3L);
        b1.setProject("BETA");
        b1.setPriority(1);

        FeatureRequest b2 = existing(Status.OPEN, false);
        b2.setId(4L);
        b2.setProject("beta");
        b2.setPriority(2);

        List<Long> order = List.of(2L, 4L, 1L, 3L);
        when(repository.findAllById(order)).thenReturn(List.of(a2, b2, a1, b1));
        when(repository.findOrderedByProject("alpha", FeatureRequestService.ACTIVE_STATUSES)).thenReturn(List.of(a1, a2));
        when(repository.findOrderedByProject("beta", FeatureRequestService.ACTIVE_STATUSES)).thenReturn(List.of(b1, b2));
        when(repository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        service.reorder(order);
        assertEquals(1, a2.getPriority());
        assertEquals(2, a1.getPriority());
        assertEquals(1, b2.getPriority());
        assertEquals(2, b1.getPriority());

        // Incomplete project (missing b1) fails validation
        List<Long> incomplete = List.of(2L, 4L, 1L);
        when(repository.findAllById(incomplete)).thenReturn(List.of(a2, b2, a1));
        assertThrows(IllegalArgumentException.class, () -> service.reorder(incomplete));
    }

    @Test
    @DisplayName("create serializes per-project priority assignment across concurrent threads")
    void createSerializesPerProjectPriority() throws Exception {
        java.util.concurrent.atomic.AtomicInteger maxPriority = new java.util.concurrent.atomic.AtomicInteger(0);
        when(repository.maxPriorityByProject(eq("alpha"), eq(FeatureRequestService.ACTIVE_STATUSES)))
                .thenAnswer(inv -> maxPriority.get());
        when(repository.save(any())).thenAnswer(inv -> {
            FeatureRequest req = inv.getArgument(0);
            // Simulate small DB latency; without per-project lock, concurrent threads would read the same maxPriority.
            Thread.sleep(10);
            maxPriority.set(req.getPriority());
            return req;
        });

        int threads = 8;
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(threads);
        java.util.concurrent.CountDownLatch start = new java.util.concurrent.CountDownLatch(1);
        List<java.util.concurrent.Future<Integer>> futures = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            int idx = i;
            futures.add(pool.submit(() -> {
                start.await();
                return service.create("Feature / " + idx, "desc", true, false, "Alpha").getPriority();
            }));
        }
        start.countDown();
        java.util.Set<Integer> priorities = new java.util.HashSet<>();
        for (var f : futures) {
            priorities.add(f.get());
        }
        pool.shutdown();

        assertEquals(threads, priorities.size());
        for (int p = 1; p <= threads; p++) {
            assertTrue(priorities.contains(p), "Missing priority " + p);
        }
    }
}
