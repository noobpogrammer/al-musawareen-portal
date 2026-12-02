-- Match the RPC authorization for administrators holding multiple roles.
CREATE POLICY "Approved administrators can read assignment history"
ON public.assignments FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.members m WHERE m.id = (SELECT auth.uid())
  AND m.status = 'approved' AND (m.role = 'admin' OR 'admin' = ANY(m.roles))));
