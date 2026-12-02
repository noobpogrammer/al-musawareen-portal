-- Connect existing templates to committed writes through the private dispatcher.
-- No client secret, RLS change, or public webhook endpoint is introduced.
CREATE FUNCTION private.guard_report_grading()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.grade IS NOT DISTINCT FROM OLD.grade THEN RETURN NEW; END IF;
  ELSIF NEW.grade IS NULL OR NEW.grade = 'Pending' THEN
    RETURN NEW;
  END IF;
  -- Keep privileged maintenance available; API callers must be approved admins.
  IF current_user IN ('postgres','supabase_admin','service_role') THEN RETURN NEW; END IF;
  IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.members m
    WHERE m.id=auth.uid() AND m.status='approved' AND (m.role='admin' OR 'admin'=ANY(m.roles))) THEN
    RAISE EXCEPTION 'Approved administrator access required to grade reports.' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.guard_report_grading() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_report_grading BEFORE INSERT OR UPDATE OF grade ON public.shot_reports
  FOR EACH ROW EXECUTE FUNCTION private.guard_report_grading();

CREATE FUNCTION private.notify_review_allocation_coverage()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  changed_fields text[] := ARRAY[]::text[];
  field_name text;
  label text;
  recipients text[];
BEGIN
  IF TG_TABLE_NAME = 'shot_reports' THEN
    IF NEW.grade IS DISTINCT FROM OLD.grade AND nullif(btrim(NEW.grade), '') IS NOT NULL
      AND lower(btrim(NEW.grade)) <> 'pending' THEN
      PERFORM private.dispatch_change_email('assignment_graded', ARRAY[NEW.its_number],
        jsonb_build_object('memberName',NEW.user_name,'assignment',NEW.assignment_title,'grade',NEW.grade));
    END IF;
  ELSIF TG_TABLE_NAME = 'sharaf_allocations' THEN
    FOREACH field_name IN ARRAY ARRAY['its_number','event_type','location','zone','date','from_time','to_time','data_copying_deadline_date','data_copying_deadline_time'] LOOP
      IF to_jsonb(NEW)->field_name IS DISTINCT FROM to_jsonb(OLD)->field_name THEN
        label := CASE field_name WHEN 'its_number' THEN 'Assigned member ITS'
          WHEN 'event_type' THEN 'Event' WHEN 'location' THEN 'Location' WHEN 'zone' THEN 'Zone'
          WHEN 'date' THEN 'Date' WHEN 'from_time' THEN 'From time' WHEN 'to_time' THEN 'To time'
          WHEN 'data_copying_deadline_date' THEN 'Copying deadline date' ELSE 'Copying deadline time' END;
        changed_fields := array_append(changed_fields, label || ': ' ||
          coalesce(nullif(to_jsonb(OLD)->>field_name,''),'Not specified') || ' → ' ||
          coalesce(nullif(to_jsonb(NEW)->>field_name,''),'Not specified'));
      END IF;
    END LOOP;
    IF cardinality(changed_fields)>0 THEN
      SELECT array_agg(DISTINCT its) INTO recipients FROM unnest(ARRAY[OLD.its_number, NEW.its_number]) AS u(its);
      PERFORM private.dispatch_change_email('sharaf_updated', recipients,
        jsonb_build_object('event',NEW.event_type,'changeSummary',array_to_string(changed_fields,' | ')));
    END IF;
  ELSIF TG_TABLE_NAME = 'coverage_requests' THEN
    PERFORM private.dispatch_change_email('coverage_request_received', ARRAY[]::text[],
      jsonb_build_object('organization',NEW.organization_name,'event',NEW.event_name));
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Review/allocation/coverage notification failed (SQLSTATE %).', SQLSTATE;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.notify_review_allocation_coverage() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER email_report_reviewed AFTER UPDATE OF grade ON public.shot_reports
  FOR EACH ROW WHEN (NEW.grade IS DISTINCT FROM OLD.grade) EXECUTE FUNCTION private.notify_review_allocation_coverage();
CREATE TRIGGER email_sharaf_updated AFTER UPDATE ON public.sharaf_allocations
  FOR EACH ROW EXECUTE FUNCTION private.notify_review_allocation_coverage();
CREATE TRIGGER email_coverage_requested AFTER INSERT ON public.coverage_requests
  FOR EACH ROW EXECUTE FUNCTION private.notify_review_allocation_coverage();
-- Coverage status updates do not send another new-request email.
-- Safar Mode remains unchanged.
