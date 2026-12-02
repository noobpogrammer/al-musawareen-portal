-- Retain assignment context: star calculations use topics and copying deadlines.
ALTER TABLE public.assignments
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN deleted_by uuid;

CREATE FUNCTION public.guard_assignment_history()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Use delete_assignment_safely; assignment history must be retained.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.deleted_at IS NOT NULL OR NEW.deleted_by IS NOT NULL THEN
      RAISE EXCEPTION 'New assignments cannot be deleted.' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Deleted assignment history is immutable.' USING ERRCODE = '42501';
  END IF;
  IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at OR NEW.deleted_by IS DISTINCT FROM OLD.deleted_by THEN
    IF auth.uid() IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.members m WHERE m.id = auth.uid() AND m.status = 'approved'
        AND (m.role = 'admin' OR 'admin' = ANY(m.roles))
    ) THEN
      RAISE EXCEPTION 'Approved administrator access required.' USING ERRCODE = '42501';
    END IF;
    IF NEW.deleted_at IS NULL OR
      (to_jsonb(NEW) - 'deleted_at' - 'deleted_by') IS DISTINCT FROM
      (to_jsonb(OLD) - 'deleted_at' - 'deleted_by') THEN
      RAISE EXCEPTION 'Deletion must preserve all assignment details.' USING ERRCODE = '42501';
    END IF;
    NEW.deleted_at := clock_timestamp();
    NEW.deleted_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_assignment_history() FROM PUBLIC;
CREATE TRIGGER guard_assignment_history BEFORE INSERT OR UPDATE OR DELETE ON public.assignments
FOR EACH ROW EXECUTE FUNCTION public.guard_assignment_history();

-- Existing coordinator write policies remain; the trigger restricts deletion.
CREATE POLICY "Approved administrators can update assignments"
ON public.assignments FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.members m WHERE m.id = (SELECT auth.uid())
  AND m.status = 'approved' AND (m.role = 'admin' OR 'admin' = ANY(m.roles))))
WITH CHECK (EXISTS (SELECT 1 FROM public.members m WHERE m.id = (SELECT auth.uid())
  AND m.status = 'approved' AND (m.role = 'admin' OR 'admin' = ANY(m.roles))));

CREATE FUNCTION public.delete_assignment_safely(target_assignment_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE target public.assignments;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.members m WHERE m.id = auth.uid() AND m.status = 'approved'
      AND (m.role = 'admin' OR 'admin' = ANY(m.roles))
  ) THEN
    RAISE EXCEPTION 'Approved administrator access required.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO target FROM public.assignments WHERE id = target_assignment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assignment not found or not accessible.' USING ERRCODE = 'P0002';
  END IF;
  IF target.deleted_at IS NULL THEN
    UPDATE public.assignments SET deleted_at = clock_timestamp(), deleted_by = auth.uid()
      WHERE id = target_assignment_id RETURNING * INTO target;
  END IF;
  RETURN to_jsonb(target);
END;
$$;
REVOKE ALL ON FUNCTION public.delete_assignment_safely(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_assignment_safely(uuid) TO authenticated;

-- RLS continues to determine which connected dashboards may receive each row.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') AND NOT EXISTS (
    SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public' AND tablename = 'assignments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.assignments;
  END IF;
END $$;
