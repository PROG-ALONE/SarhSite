create table public.store_activation_email_outbox (
  entitlement_id uuid primary key references public.store_entitlements(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  last_attempt_at timestamptz,
  last_requested_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  lease_id uuid,
  lease_expires_at timestamptz,
  last_error text check (last_error in ('email_unavailable', 'configuration', 'delivery_failed')),
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.store_activation_email_outbox enable row level security;
revoke all on public.store_activation_email_outbox from public, anon, authenticated;

create function public.enqueue_store_activation_email()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.store_activation_email_outbox (entitlement_id)
  values (new.id) on conflict (entitlement_id) do nothing;
  return new;
end;
$$;

create trigger store_entitlement_email_outbox
after insert on public.store_entitlements
for each row execute function public.enqueue_store_activation_email();

create function public.request_store_activation_email(p_entitlement_id uuid)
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
      last_error = null, lease_id = null, lease_expires_at = null
  where entitlement_id = p_entitlement_id;
end;
$$;

create function public.claim_store_activation_email(p_entitlement_id uuid default null)
returns table(entitlement_id uuid, lease_id uuid)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  return query
  with candidate as (
    select q.entitlement_id from public.store_activation_email_outbox q
    where (p_entitlement_id is null or q.entitlement_id = p_entitlement_id)
      and q.status in ('pending', 'failed')
      and q.next_attempt_at <= now()
      and (q.lease_expires_at is null or q.lease_expires_at <= now())
    order by q.next_attempt_at
    for update skip locked limit 1
  )
  update public.store_activation_email_outbox q
  set lease_id = gen_random_uuid(), lease_expires_at = now() + interval '2 minutes',
      status = 'pending', attempts = q.attempts + 1, last_attempt_at = now()
  from candidate c where q.entitlement_id = c.entitlement_id
  returning q.entitlement_id, q.lease_id;
end;
$$;

create function public.finish_store_activation_email(
  p_entitlement_id uuid, p_lease_id uuid, p_sent boolean, p_error text default null
)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare v_count integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if not p_sent and coalesce(p_error, '') not in ('email_unavailable', 'configuration', 'delivery_failed') then
    raise exception 'Invalid delivery error.' using errcode = '22023';
  end if;
  update public.store_activation_email_outbox
  set status = case when p_sent then 'sent' else 'failed' end,
      sent_at = case when p_sent then now() else sent_at end,
      last_error = case when p_sent then null else p_error end,
      next_attempt_at = case when p_sent then now() else now() + interval '5 minutes' end,
      lease_id = null, lease_expires_at = null
  where entitlement_id = p_entitlement_id and lease_id = p_lease_id;
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

create function public.get_store_activation_email_statuses()
returns table(
  entitlement_id uuid, order_id uuid, product_slug text, license_status text,
  delivery_status text, attempts integer, last_attempt_at timestamptz, last_error text
)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.store_admins where user_id = auth.uid()
  ) then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  return query
  select e.id, e.order_id, e.product_slug, e.status, coalesce(q.status, 'pending'),
         coalesce(q.attempts, 0), q.last_attempt_at, q.last_error
  from public.store_entitlements e
  left join public.store_activation_email_outbox q on q.entitlement_id = e.id
  order by e.issued_at desc limit 100;
end;
$$;

revoke all on function public.enqueue_store_activation_email() from public, anon, authenticated;
revoke all on function public.request_store_activation_email(uuid) from public, anon;
revoke all on function public.claim_store_activation_email(uuid) from public, anon, authenticated;
revoke all on function public.finish_store_activation_email(uuid, uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.get_store_activation_email_statuses() from public, anon;
grant execute on function public.request_store_activation_email(uuid) to authenticated;
grant execute on function public.claim_store_activation_email(uuid) to service_role;
grant execute on function public.finish_store_activation_email(uuid, uuid, boolean, text) to service_role;
grant execute on function public.get_store_activation_email_statuses() to authenticated;
