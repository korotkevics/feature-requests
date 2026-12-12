package ch.korotkevics.featurerequests.controller;

import ch.korotkevics.featurerequests.domain.FeatureRequest;
import ch.korotkevics.featurerequests.service.FeatureRequestService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.data.domain.PageImpl;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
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
}
