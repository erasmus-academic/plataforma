-- Protect audit.event at the database level against updates, deletes and
-- truncates (ADR-019, S-15). While the app connects as the owner, this guards
-- against accidental mutations; full protection against the app arrives with
-- the unprivileged ea_app role (S-02).
CREATE OR REPLACE FUNCTION "audit"."prevent_event_mutation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	RAISE EXCEPTION 'audit.event is append-only (% is not allowed)', TG_OP
		USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION "audit"."prevent_event_mutation"() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER "audit_event_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "audit"."event"
FOR EACH STATEMENT
EXECUTE FUNCTION "audit"."prevent_event_mutation"();
