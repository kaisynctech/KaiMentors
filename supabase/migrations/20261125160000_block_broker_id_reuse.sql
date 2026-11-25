-- One broker account ID can be verified for only one student per academy
-- and broker connection. Before this, one real XM login ID could be
-- submitted by any number of students of the same academy and each of
-- them was verified. Applies to every verification academy.
--
-- The same person can still verify in two academies, because each academy
-- has its own broker affiliate. IDs are compared trimmed and case-insensitive.
--
-- RUN THIS READ-ONLY CHECK FIRST. The index cannot be created while
-- duplicates exist. Any rows it returns must be resolved by the academy's
-- mentor (reject or correct the extra students) before applying:
--
--   select
--     sa.trader_id,
--     p.slug as portal_slug,
--     sa.trader_broker_account_id,
--     lower(btrim(sa.broker_account_identifier)) as broker_id,
--     count(*) as students,
--     array_agg(sa.id order by sa.submitted_at) as application_ids
--   from public.student_applications sa
--   join public.portals p on p.id = sa.portal_id
--   where sa.status <> 'rejected'
--     and (sa.status = 'verified' or sa.broker_verified)
--     and nullif(btrim(sa.broker_account_identifier), '') is not null
--   group by 1, 2, 3, 4
--   having count(*) > 1
--   order by students desc;

create unique index if not exists student_applications_verified_broker_id_key
  on public.student_applications (
    trader_id,
    coalesce(trader_broker_account_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(btrim(broker_account_identifier))
  )
  where status <> 'rejected'
    and (status = 'verified' or broker_verified)
    and nullif(btrim(broker_account_identifier), '') is not null;

comment on index public.student_applications_verified_broker_id_key is
  'A broker account ID can be verified for only one student per academy and broker connection.';
