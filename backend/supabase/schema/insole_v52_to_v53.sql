BEGIN;
CREATE SCHEMA allways_private;
REVOKE ALL ON SCHEMA allways_private FROM PUBLIC, anon, authenticated;

CREATE TABLE allways_private.approved_operators (
    auth_user_id uuid PRIMARY KEY,
    revoked_at timestamptz
);

CREATE TABLE allways_private.participant_access (
    participant_id bigint PRIMARY KEY REFERENCES public.participants ON DELETE CASCADE,
    auth_user_id uuid NOT NULL,
    auth_session_id uuid,
    revoked_at timestamptz
);
CREATE INDEX participant_access_subject ON allways_private.participant_access (auth_user_id);
CREATE UNIQUE INDEX participant_access_visitor_session
    ON allways_private.participant_access (auth_session_id) WHERE auth_session_id IS NOT NULL;

CREATE TABLE allways_private.visitor_admissions (
    subject_digest bytea PRIMARY KEY CHECK (octet_length(subject_digest) = 32),
    session_digest bytea NOT NULL UNIQUE CHECK (octet_length(session_digest) = 32),
    registration_id uuid NOT NULL,
    participant_id bigint UNIQUE REFERENCES public.participants ON DELETE SET NULL,
    retain_until timestamptz NOT NULL
);
CREATE INDEX visitor_admissions_expiry ON allways_private.visitor_admissions (retain_until);

ALTER TABLE allways_private.approved_operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE allways_private.participant_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE allways_private.visitor_admissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA allways_private FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.purge_expired_participants()
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE deleted_count bigint;
BEGIN
    DELETE FROM public.participants WHERE expires_at <= clock_timestamp();
    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    DELETE FROM allways_private.visitor_admissions
    WHERE retain_until <= clock_timestamp() AND participant_id IS NULL;
    RETURN deleted_count;
END $$;
REVOKE EXECUTE ON FUNCTION public.purge_expired_participants() FROM PUBLIC, anon, authenticated;
COMMIT;
