ALTER TABLE public.feature_request
    ADD COLUMN version bigint NOT NULL DEFAULT 0;
