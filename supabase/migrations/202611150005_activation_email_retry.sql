alter table public.store_activation_email_outbox
  add column cycle_attempts integer not null default 0 check (cycle_attempts between 0 and 5);

alter table public.store_activation_email_outbox
  drop constraint store_activation_email_outbox_status_check;
alter table public.store_activation_email_outbox
  add constraint store_activation_email_outbox_status_check
  check (status in ('pending', 'sent', 'failed', 'failed_final'));

create or replace function public.request_store_activation_email(p_entitlement_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user_id uuid := auth.uid();
  v_outbox public.store_activation_email_outbox%rowtype;
begin
  if v_user_id is null then
    raise exception 'سجّل الدخول أولاً.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.store_entitlements e
    join public.store_orders o on o.id = e.order_id and o.user_id = e.user_id
    where e.id = p_entitlement_id and e.status <> 'revoked'
      and o.status in ('paid', 'partially_refunded')
      and (e.user_id = v_user_id or exists (
        select 1 from public.store_admins a where a.user_id = v_user_id
      ))
  ) then
    raise exception 'الترخيص غير متاح لإعادة الإرسال.' using errcode = '42501';
  end if;
  insert into public.store_activation_email_outbox(entitlement_id)
  values (p_entitlement_id) on conflict (entitlement_id) do nothing;
  select * into v_outbox from public.store_activation_email_outbox
  where entitlement_id = p_entitlement_id for update;
  if v_outbox.last_requested_at > now() - interval '1 minute'
     or v_outbox.last_attempt_at > now() - interval '1 minute'
     or v_outbox.lease_expires_at > now() then
    raise exception 'انتظر دقيقة قبل إعادة المحاولة.' using errcode = 'P0001';
  end if;
  update public.store_activation_email_outbox
  set status = 'pending', next_attempt_at = now(), last_requested_at = now(),
      cycle_attempts = 0, last_error = null, lease_id = null, lease_expires_at = null
  where entitlement_id = p_entitlement_id;
end;
$$;

create or replace function public.claim_store_activation_email(p_entitlement_id uuid default null)
returns table(entitlement_id uuid, lease_id uuid)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  update public.store_activation_email_outbox q
  set status = 'failed_final', last_error = 'delivery_failed', lease_id = null, lease_expires_at = null
  where (p_entitlement_id is null or q.entitlement_id = p_entitlement_id)
    and q.status = 'pending' and q.cycle_attempts >= 5
    and q.lease_expires_at is not null and q.lease_expires_at <= now();

  return query
  with candidate as (
    select q.entitlement_id from public.store_activation_email_outbox q
    where (p_entitlement_id is null or q.entitlement_id = p_entitlement_id)
      and q.status in ('pending', 'failed') and q.cycle_attempts < 5
      and q.next_attempt_at <= now()
      and (q.lease_expires_at is null or q.lease_expires_at <= now())
    order by q.next_attempt_at
    for update skip locked limit 1
  )
  update public.store_activation_email_outbox q
  set lease_id = gen_random_uuid(), lease_expires_at = now() + interval '2 minutes',
      status = 'pending', attempts = q.attempts + 1,
      cycle_attempts = q.cycle_attempts + 1, last_attempt_at = now()
  from candidate c where q.entitlement_id = c.entitlement_id
  returning q.entitlement_id, q.lease_id;
end;
$$;

create or replace function public.finish_store_activation_email(
  p_entitlement_id uuid, p_lease_id uuid, p_sent boolean, p_error text default null
)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare v_count integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if p_sent is null or (not p_sent and coalesce(p_error, '') not in ('email_unavailable', 'configuration', 'delivery_failed')) then
    raise exception 'Invalid delivery result.' using errcode = '22023';
  end if;
  update public.store_activation_email_outbox
  set status = case when p_sent then 'sent' when cycle_attempts >= 5 then 'failed_final' else 'failed' end,
      sent_at = case when p_sent then now() else sent_at end,
      last_error = case when p_sent then null else p_error end,
      next_attempt_at = case when p_sent then now()
        else now() + interval '5 minutes' * power(2, greatest(0, cycle_attempts - 1)) end,
      lease_id = null, lease_expires_at = null
  where entitlement_id = p_entitlement_id and lease_id = p_lease_id
    and lease_expires_at > now();
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;
