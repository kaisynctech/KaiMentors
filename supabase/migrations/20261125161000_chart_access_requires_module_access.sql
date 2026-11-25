-- Live chart access in the database now matches the student portal.
-- Before this, any applicant who was not rejected (including unverified
-- students) could read the mentor's daily marks and signals, and write their
-- own marks and trades, by calling the API directly. The pages already
-- required module access; the database did not.
--
-- public.has_student_module_access(trader_id) is the existing rule
-- (20261002120000): academy members and super admins pass; verification
-- academies need broker verification or full-access mode; subscription
-- academies need a current subscription. Every policy below also keeps
-- academy_charts_enabled(trader_id) and its trader_id match, so tenant
-- isolation is unchanged.
--
-- Students can still read their own marks and trades if access lapses.
-- Mentor policies are unchanged.

-- Mentor daily analysis: students read only with module access.
drop policy if exists students_read_mentor_chart_markups on public.mentor_chart_markups;
create policy students_read_mentor_chart_markups
  on public.mentor_chart_markups
  for select
  using (
    public.academy_charts_enabled(trader_id)
    and public.has_student_module_access(trader_id)
  );

drop policy if exists students_read_mentor_chart_signals on public.mentor_chart_signals;
create policy students_read_mentor_chart_signals
  on public.mentor_chart_signals
  for select
  using (
    public.academy_charts_enabled(trader_id)
    and public.has_student_module_access(trader_id)
  );

-- Student chart marks: read own; write only with module access.
drop policy if exists students_manage_own_chart_markups on public.student_chart_markups;

create policy students_read_own_chart_markups
  on public.student_chart_markups
  for select
  using (
    student_user_id = auth.uid()
    and public.academy_charts_enabled(trader_id)
    and exists (
      select 1
      from public.student_applications sa
      where sa.trader_id = student_chart_markups.trader_id
        and sa.student_user_id = auth.uid()
        and sa.status is distinct from 'rejected'
    )
  );

create policy students_insert_own_chart_markups
  on public.student_chart_markups
  for insert
  with check (
    student_user_id = auth.uid()
    and public.academy_charts_enabled(trader_id)
    and public.has_student_module_access(trader_id)
  );

create policy students_update_own_chart_markups
  on public.student_chart_markups
  for update
  using (
    student_user_id = auth.uid()
    and public.academy_charts_enabled(trader_id)
    and public.has_student_module_access(trader_id)
  )
  with check (
    student_user_id = auth.uid()
    and public.academy_charts_enabled(trader_id)
    and public.has_student_module_access(trader_id)
  );

create policy students_delete_own_chart_markups
  on public.student_chart_markups
  for delete
  using (
    student_user_id = auth.uid()
    and public.academy_charts_enabled(trader_id)
    and public.has_student_module_access(trader_id)
  );

-- Student trade journal: read own; write only with module access.
drop policy if exists students_manage_own_trades on public.student_trades;

create policy students_read_own_trades
  on public.student_trades
  for select
  using (
    student_user_id = auth.uid()
    and public.academy_charts_enabled(trader_id)
    and exists (
      select 1
      from public.student_applications sa
      where sa.trader_id = student_trades.trader_id
        and sa.student_user_id = auth.uid()
        and sa.status is distinct from 'rejected'
    )
  );

create policy students_insert_own_trades
  on public.student_trades
  for insert
  with check (
    student_user_id = auth.uid()
    and public.academy_charts_enabled(trader_id)
    and public.has_student_module_access(trader_id)
  );

create policy students_update_own_trades
  on public.student_trades
  for update
  using (
    student_user_id = auth.uid()
    and public.academy_charts_enabled(trader_id)
    and public.has_student_module_access(trader_id)
  )
  with check (
    student_user_id = auth.uid()
    and public.academy_charts_enabled(trader_id)
    and public.has_student_module_access(trader_id)
  );

create policy students_delete_own_trades
  on public.student_trades
  for delete
  using (
    student_user_id = auth.uid()
    and public.academy_charts_enabled(trader_id)
    and public.has_student_module_access(trader_id)
  );

notify pgrst, 'reload schema';
