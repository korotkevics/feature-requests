package ch.korotkevics.featurerequests.controller;

import ch.korotkevics.featurerequests.domain.FeatureRequest;
import ch.korotkevics.featurerequests.service.FeatureRequestService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.data.domain.PageImpl;
import org.springframework.http.MediaType;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(FeatureRequestController.class)
class FeatureRequestControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private FeatureRequestService service;

    @Test
    void activeFiltersByProject() throws Exception {
        FeatureRequest req = new FeatureRequest("Chart / Zoom", "Add zoom");
        req.setId(10L);
        req.setProject("demo-app");

        when(service.activePage(0, 10, null, null, null, "demo-app"))
                .thenReturn(new PageImpl<>(List.of(req)));

        mockMvc.perform(get("/api/requests/active").param("project", "demo-app"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].project").value("demo-app"))
                .andExpect(jsonPath("$.content[0].feature").value("Chart / Zoom"));
    }

    @Test
    void projectsReturnsDistinctList() throws Exception {
        when(service.distinctProjects()).thenReturn(List.of("alpha", "demo-app"));

        mockMvc.perform(get("/api/requests/projects"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0]").value("alpha"))
                .andExpect(jsonPath("$[1]").value("demo-app"));
    }

    @Test
    void createPassesProjectTag() throws Exception {
        FeatureRequest created = new FeatureRequest("Settings / Dark Mode", "Persist toggle");
        created.setId(11L);
        created.setProject("demo-app");

        when(service.create(eq("Settings / Dark Mode"), eq("Persist toggle"), isNull(), isNull(), eq("demo-app")))
                .thenReturn(created);

        mockMvc.perform(post("/api/requests")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"feature\":\"Settings / Dark Mode\",\"description\":\"Persist toggle\",\"project\":\"demo-app\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(11))
                .andExpect(jsonPath("$.project").value("demo-app"));
    }

    @Test
    void getByIdReturns404WhenMissing() throws Exception {
        when(service.getById(999L)).thenThrow(new NoSuchElementException("Not found"));

        mockMvc.perform(get("/api/requests/999"))
                .andExpect(status().isNotFound());
    }

    @Test
    void nextBatchForwardsProject() throws Exception {
        when(service.getNextDispatchBatch("demo-app"))
                .thenReturn(Map.of("allowedParallelization", 1, "selected", List.of()));

        mockMvc.perform(get("/api/requests/next-batch").param("project", "demo-app"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.allowedParallelization").value(1));
    }

    @Test
    void pageSizeIsClampedBetween1And100() throws Exception {
        when(service.activePage(eq(0), eq(1), isNull(), isNull(), isNull(), isNull()))
                .thenReturn(new PageImpl<>(List.of()));
        when(service.stagedPage(eq(0), eq(100), isNull(), isNull(), isNull(), isNull(), isNull()))
                .thenReturn(new PageImpl<>(List.of()));
        when(service.completedPage(eq(0), eq(1), isNull(), isNull(), isNull(), isNull(), isNull()))
                .thenReturn(new PageImpl<>(List.of()));

        mockMvc.perform(get("/api/requests/active").param("size", "0"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/requests/staged").param("size", "500"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/requests/completed").param("size", "-5"))
                .andExpect(status().isOk());
    }

    @Test
    void exceptionHandlersMap400_404_409AcrossEndpoints() throws Exception {
        when(service.updateTexts(eq(1L), any(), any(), any(), any(), any()))
                .thenThrow(new IllegalArgumentException("Feature must not exceed 500 characters"));
        mockMvc.perform(patch("/api/requests/1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"feature\":\"too long\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Feature must not exceed 500 characters"));

        when(service.advance(2L, null, null, false))
                .thenThrow(new IllegalStateException("Request is on hold"));
        mockMvc.perform(post("/api/requests/2/advance"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("Request is on hold"));

        when(service.advance(3L, null, null, false))
                .thenThrow(new ObjectOptimisticLockingFailureException(FeatureRequest.class, 3L));
        mockMvc.perform(post("/api/requests/3/advance"))
                .andExpect(status().isConflict());

        org.mockito.Mockito.doThrow(new NoSuchElementException("Not found")).when(service).delete(999L);
        mockMvc.perform(delete("/api/requests/999"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error").value("Not found"));
    }

    @Test
    void advanceForwardsExpectedStatusAndVerifyFlags() throws Exception {
        FeatureRequest verified = new FeatureRequest("Chart / Zoom", "Add zoom");
        verified.setId(15L);
        verified.setStatus(FeatureRequest.Status.HUMAN_VERIFIED);

        when(service.advance(15L, null, "COMPLETED", true)).thenReturn(verified);

        mockMvc.perform(post("/api/requests/15/advance")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"expectedStatus\":\"COMPLETED\",\"verify\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(15))
                .andExpect(jsonPath("$.status").value("HUMAN_VERIFIED"));
    }

    @Test
    void legacyMaintenancePathIsRemoved() throws Exception {
        mockMvc.perform(get("/api/maintenance/requests"))
                .andExpect(status().isNotFound());
    }
}
