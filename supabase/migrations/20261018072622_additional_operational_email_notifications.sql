-- Notify only after successful changes. pg_net dispatches after transaction commit.
-- Reuse the existing Vault/webhook secret; clients never receive it.
CREATE SCHEMA IF NOT EXISTS private;

CREATE FUNCTION private.dispatch_change_email(kind text, recipients text[], details jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE webhook_secret text;
BEGIN
  SELECT decrypted_secret INTO webhook_secret FROM vault.decrypted_secrets
    WHERE name = 'registration_webhook_secret' ORDER BY created_at DESC LIMIT 1;
  IF webhook_secret IS NULL OR length(webhook_secret) = 0 THEN
    RAISE WARNING 'Operational change email skipped: webhook secret missing.';
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := 'https://ceudhwrdplcumvojcrvp.supabase.co/functions/v1/send-operational-email',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-registration-webhook-secret', webhook_secret),
    body := jsonb_build_object('notificationType', kind, 'recipientItsNumbers', recipients, 'data', details),
    timeout_milliseconds := 5000);
EXCEPTION WHEN OTHERS THEN
  -- Operational writes must not fail because notification enqueue failed.
  RAISE WARNING 'Operational change email enqueue failed (SQLSTATE %).', SQLSTATE;
END $$;
REVOKE ALL ON FUNCTION private.dispatch_change_email(text, text[], jsonb) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION private.notify_operational_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  response record;
  member_name text;
  changed_fields text[] := ARRAY[]::text[];
  field_name text;
  role_names text;
  permission_names text;
BEGIN
  IF TG_TABLE_NAME = 'assignments' THEN
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      PERFORM private.dispatch_change_email('assignment_deleted', NEW.assigned_users,
        jsonb_build_object('assignment', coalesce(NEW.miqaat_name, NEW.zone, 'Assignment'), 'date', NEW.date, 'zone', NEW.zone));
    END IF;
  ELSIF TG_TABLE_NAME = 'shot_reports' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM private.dispatch_change_email('shot_report_submitted', ARRAY[NEW.its_number],
        jsonb_build_object('memberName', NEW.user_name, 'assignment', NEW.assignment_title,
          'submittedAt', NEW.timestamp, 'submissionMethod', CASE WHEN NEW.submission_method = 'physical_card' THEN 'Physical card' ELSE 'Google Drive' END));
    ELSIF (to_jsonb(NEW) - ARRAY['grade', 'admin_override', 'red_star_flags']) IS DISTINCT FROM
          (to_jsonb(OLD) - ARRAY['grade', 'admin_override', 'red_star_flags']) THEN
      PERFORM private.dispatch_change_email('shot_report_resubmitted', ARRAY[NEW.its_number],
        jsonb_build_object('memberName', NEW.user_name, 'assignment', NEW.assignment_title,
          'submittedAt', NEW.timestamp, 'submissionMethod', CASE WHEN NEW.submission_method = 'physical_card' THEN 'Physical card' ELSE 'Google Drive' END));
    END IF;
  ELSIF TG_TABLE_NAME = 'miqaat_requests' THEN
    FOR response IN SELECT key AS its, value FROM jsonb_each(NEW.member_responses) LOOP
      IF response.value->>'status' IN ('accepted', 'declined') AND
        (response.value->>'status') IS DISTINCT FROM (OLD.member_responses->response.its->>'status') THEN
        SELECT full_name INTO member_name FROM public.members WHERE its_id = response.its;
        PERFORM private.dispatch_change_email('miqaat_response', ARRAY[response.its],
          jsonb_build_object('memberName', coalesce(member_name, response.its), 'miqaat', NEW.miqaat_name,
            'date', CASE WHEN NEW.from_date = NEW.to_date THEN NEW.from_date::text ELSE NEW.from_date::text || ' to ' || NEW.to_date::text END,
            'response', response.value->>'status', 'declineReason', CASE WHEN response.value->>'status' = 'declined' THEN response.value->>'declineReason' ELSE NULL END));
      END IF;
    END LOOP;
  ELSIF TG_TABLE_NAME = 'sharaf_allocations' THEN
    PERFORM private.dispatch_change_email('sharaf_removed', ARRAY[OLD.its_number],
      jsonb_build_object('event', OLD.event_type, 'date', OLD.date, 'location', coalesce(nullif(OLD.location, ''), OLD.zone)));
  ELSIF TG_TABLE_NAME = 'members' AND OLD.status = 'approved' AND NEW.status = 'approved' THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.roles IS DISTINCT FROM OLD.roles OR NEW.hr_permissions IS DISTINCT FROM OLD.hr_permissions THEN
      SELECT string_agg(DISTINCT role_name, ', ' ORDER BY role_name) INTO role_names
        FROM unnest(array_append(coalesce(NEW.roles, ARRAY[]::text[]), NEW.role)) AS r(role_name);
      SELECT string_agg(key, ', ' ORDER BY key) INTO permission_names
        FROM jsonb_each(coalesce(NEW.hr_permissions, '{}'::jsonb)) WHERE value = 'true'::jsonb;
      PERFORM private.dispatch_change_email('member_access_updated', ARRAY[NEW.its_id],
        jsonb_build_object('memberName', NEW.full_name, 'roles', role_names, 'permissions', coalesce(permission_names, 'None')));
    END IF;
    FOREACH field_name IN ARRAY ARRAY['full_name','mobile','email','city_raza','city_domicile','date_arrival','mohalla','dp_url','cameras','lenses','other_equipment'] LOOP
      IF to_jsonb(NEW)->field_name IS DISTINCT FROM to_jsonb(OLD)->field_name THEN
        changed_fields := array_append(changed_fields, CASE field_name
          WHEN 'full_name' THEN 'Full name' WHEN 'mobile' THEN 'Mobile number' WHEN 'email' THEN 'Email address'
          WHEN 'city_raza' THEN 'City of Raza' WHEN 'city_domicile' THEN 'City of domicile' WHEN 'date_arrival' THEN 'Arrival date'
          WHEN 'mohalla' THEN 'Mohalla' WHEN 'dp_url' THEN 'Profile photo' WHEN 'cameras' THEN 'Cameras'
          WHEN 'lenses' THEN 'Lenses' ELSE 'Other equipment' END);
      END IF;
    END LOOP;
    IF cardinality(changed_fields) > 0 THEN
      PERFORM private.dispatch_change_email('member_profile_updated', ARRAY[NEW.its_id],
        jsonb_build_object('memberName', NEW.full_name, 'changedFields', array_to_string(changed_fields, ', ')));
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Operational change notification failed (SQLSTATE %).', SQLSTATE;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.notify_operational_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER email_assignment_deleted AFTER UPDATE OF deleted_at ON public.assignments
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION private.notify_operational_change();
CREATE TRIGGER email_shot_report_saved AFTER INSERT OR UPDATE ON public.shot_reports
  FOR EACH ROW EXECUTE FUNCTION private.notify_operational_change();
CREATE TRIGGER email_miqaat_response AFTER UPDATE OF member_responses ON public.miqaat_requests
  FOR EACH ROW WHEN (OLD.member_responses IS DISTINCT FROM NEW.member_responses) EXECUTE FUNCTION private.notify_operational_change();
CREATE TRIGGER email_sharaf_removed AFTER DELETE ON public.sharaf_allocations
  FOR EACH ROW EXECUTE FUNCTION private.notify_operational_change();
CREATE TRIGGER email_member_details_changed AFTER UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION private.notify_operational_change();
-- No trigger on app_settings: Safar Mode emails remain disabled.
