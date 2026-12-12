ALTER TABLE public.feature_request
    ADD COLUMN project character varying(100) NOT NULL DEFAULT 'default';

CREATE INDEX idx_feature_request_project ON public.feature_request (project);
