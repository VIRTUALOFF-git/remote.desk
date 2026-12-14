CREATE FUNCTION journal_forbid_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Журнал можно только дополнять';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER journal_append_only
  BEFORE UPDATE OR DELETE ON journal
  FOR EACH ROW EXECUTE FUNCTION journal_forbid_change();
--> statement-breakpoint
CREATE TRIGGER journal_no_truncate
  BEFORE TRUNCATE ON journal
  FOR EACH STATEMENT EXECUTE FUNCTION journal_forbid_change();
