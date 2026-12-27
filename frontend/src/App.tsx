import React, { useCallback, useEffect, useState } from 'react';
import { Container, Form, Navbar } from 'react-bootstrap';
import {
  FeatureRequestsTab,
  SuggestionCapture,
  configureFeatureRequests,
} from '@korotkevics/feature-requests-ui';

export default function App() {
  const [projects, setProjects] = useState<string[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('project') || '';
  });

  const fetchProjects = useCallback(() => {
    fetch('/api/requests/projects')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        const merged = Array.from(new Set(['feature-requests', ...list])).sort();
        setProjects(merged);
      })
      .catch(() => setProjects(['feature-requests']));
  }, []);

  useEffect(() => {
    fetchProjects();
    window.addEventListener('feature-requests:created', fetchProjects);
    return () => {
      window.removeEventListener('feature-requests:created', fetchProjects);
    };
  }, [fetchProjects]);

  configureFeatureRequests({
    baseUrl: '/api/requests',
    project: selectedProject || undefined,
  });

  return (
    <>
      <Navbar bg="dark" variant="dark" className="border-bottom mb-3 px-3">
        <Navbar.Brand>Feature Requests</Navbar.Brand>
        <div className="ms-auto d-flex align-items-center gap-2">
          <Form.Label className="mb-0 text-muted small">Project:</Form.Label>
          <Form.Select
            size="sm"
            style={{ width: 180 }}
            value={selectedProject}
            onChange={(e) => setSelectedProject(e.target.value)}
          >
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </Form.Select>
        </div>
      </Navbar>

      <Container fluid className="px-4 pb-5">
        <FeatureRequestsTab
          key={selectedProject}
          project={selectedProject || undefined}
          apiBaseUrl="/api/requests"
        />
      </Container>

      <SuggestionCapture
        project={selectedProject || 'feature-requests'}
        apiBaseUrl="/api/requests"
      />
    </>
  );
}
