alter table public.store_orders
  drop constraint if exists store_orders_status_check;

alter table public.store_orders
  add constraint store_orders_status_check
  check (status in ('pending', 'paid', 'partially_refunded', 'cancelled', 'failed', 'refunded'));

drop function if exists public.refund_store_order(text, text);

create table if not exists public.store_refund_requests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.store_orders (id) on delete restrict,
  user_id uuid not null references auth.users (id) on delete restrict,
  reason text not null check (char_length(btrim(reason)) between 10 and 1500),
  requested_amount_iqd integer not null check (requested_amount_iqd > 0),
  actual_amount_iqd integer check (actual_amount_iqd is null or actual_amount_iqd > 0),
  status text not null default 'submitted'
    check (status in ('submitted', 'approved', 'rejected', 'completed')),
  review_note text,
  manual_reference text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (status = 'completed' and actual_amount_iqd is not null and completed_at is not null)
    or (status <> 'completed' and actual_amount_iqd is null and completed_at is null)
  )
);

create index if not exists store_refund_requests_order_idx
  on public.store_refund_requests (order_id, created_at desc);
create index if not exists store_refund_requests_status_idx
  on public.store_refund_requests (status, created_at desc);
create unique index if not exists store_refund_requests_one_open_per_order_idx
  on public.store_refund_requests (order_id)
  where status in ('submitted', 'approved');
create unique index if not exists store_refund_requests_manual_reference_idx
  on public.store_refund_requests (lower(btrim(manual_reference)))
  where status = 'completed' and manual_reference is not null;

create table if not exists public.store_refund_status_history (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.store_refund_requests (id) on delete restrict,
  previous_status text,
  new_status text not null
    check (new_status in ('submitted', 'approved', 'rejected', 'completed')),
  actor_user_id uuid references auth.users (id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists store_refund_status_history_request_idx
  on public.store_refund_status_history (request_id, created_at);

alter table public.store_refund_requests enable row level security;
alter table public.store_refund_status_history enable row level security;
revoke all on public.store_refund_requests, public.store_refund_status_history from anon, authenticated;
grant select on public.store_refund_requests, public.store_refund_status_history to authenticated;

drop policy if exists "Users and admins read refund requests" on public.store_refund_requests;
drop policy if exists "Users read own refund requests" on public.store_refund_requests;
create policy "Users read own refund requests"
  on public.store_refund_requests for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users and admins read refund history" on public.store_refund_status_history;
drop policy if exists "Users read own refund history" on public.store_refund_status_history;
create policy "Users read own refund history"
  on public.store_refund_status_history for select to authenticated
  using (
    exists (
      select 1
      from public.store_refund_requests r
      where r.id = request_id and r.user_id = (select auth.uid())
    )
  );

create or replace function public.submit_store_refund_request(
  p_order_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_order public.store_orders%rowtype;
  v_request public.store_refund_requests%rowtype;
  v_refunded integer;
  v_amount integer;
begin
  if v_user_id is null then
    raise exception 'سجّل الدخول أولاً.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 10 and 1500 then
    raise exception 'اكتب سبباً من 10 إلى 1500 حرف.' using errcode = '22023';
  end if;

  select * into v_order
  from public.store_orders
  where id = p_order_id and user_id = v_user_id
  for update;
  if not found then
    raise exception 'لم يُعثر على الطلب في هذا الحساب.' using errcode = 'P0002';
  end if;
  if v_order.status not in ('paid', 'partially_refunded') then
    raise exception 'لا يمكن طلب استرجاع لهذا الطلب حالياً.' using errcode = '22023';
  end if;

  select * into v_request
  from public.store_refund_requests
  where order_id = v_order.id and status in ('submitted', 'approved')
  order by created_at desc
  limit 1
  for update;
  if found then
    return jsonb_build_object(
      'id', v_request.id,
      'order_id', v_request.order_id,
      'requested_amount_iqd', v_request.requested_amount_iqd,
      'status', v_request.status,
      'created_at', v_request.created_at
    );
  end if;

  select coalesce(sum(actual_amount_iqd), 0)::integer into v_refunded
  from public.store_refund_requests
  where order_id = v_order.id and status = 'completed';

  v_amount := least(
    floor(v_order.total_iqd * 0.70)::integer,
    greatest(0, v_order.total_iqd - v_refunded)
  );
  if v_amount <= 0 then
    raise exception 'تم استرجاع المبلغ المدفوع بالكامل.' using errcode = '22023';
  end if;

  insert into public.store_refund_requests (
    order_id, user_id, reason, requested_amount_iqd
  ) values (
    v_order.id, v_user_id, btrim(p_reason), v_amount
  )
  returning * into v_request;

  insert into public.store_refund_status_history (
    request_id, previous_status, new_status, actor_user_id
  ) values (
    v_request.id, null, v_request.status, v_user_id
  );

  return jsonb_build_object(
    'id', v_request.id,
    'order_id', v_request.order_id,
    'requested_amount_iqd', v_request.requested_amount_iqd,
    'status', v_request.status,
    'created_at', v_request.created_at
  );
end;
$$;

create or replace function public.get_store_refund_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.store_admins where user_id = auth.uid()
  ) then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id,
      'order_id', r.order_id,
      'user_id', r.user_id,
      'reference_id', o.wayl_reference_id,
      'order_total_iqd', o.total_iqd,
      'reason', r.reason,
      'requested_amount_iqd', r.requested_amount_iqd,
      'actual_amount_iqd', r.actual_amount_iqd,
      'status', r.status,
      'review_note', r.review_note,
      'manual_reference', r.manual_reference,
      'created_at', r.created_at,
      'reviewed_at', r.reviewed_at,
      'completed_at', r.completed_at
    ) order by r.created_at desc)
    from public.store_refund_requests r
    join public.store_orders o on o.id = r.order_id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.review_store_refund_request(
  p_request_id uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.store_refund_requests%rowtype;
begin
  if auth.uid() is null or not exists (
    select 1 from public.store_admins where user_id = auth.uid()
  ) then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'قرار المراجعة غير صالح.' using errcode = '22023';
  end if;
  if p_decision = 'rejected' and char_length(btrim(coalesce(p_note, ''))) < 3 then
    raise exception 'أضف سبباً واضحاً للرفض.' using errcode = '22023';
  end if;

  select * into v_request
  from public.store_refund_requests
  where id = p_request_id
  for update;
  if not found then
    raise exception 'لم يُعثر على طلب الاسترجاع.' using errcode = 'P0002';
  end if;
  if v_request.status <> 'submitted' then
    raise exception 'تمت مراجعة هذا الطلب مسبقاً.' using errcode = '22023';
  end if;

  update public.store_refund_requests
  set status = p_decision,
      review_note = nullif(btrim(coalesce(p_note, '')), ''),
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      updated_at = now()
  where id = v_request.id;

  insert into public.store_refund_status_history (
    request_id, previous_status, new_status, actor_user_id, note
  ) values (
    v_request.id, v_request.status, p_decision, auth.uid(),
    nullif(btrim(coalesce(p_note, '')), '')
  );

  return jsonb_build_object('id', v_request.id, 'status', p_decision);
end;
$$;

create or replace function public.complete_store_refund_request(
  p_request_id uuid,
  p_actual_amount_iqd integer,
  p_manual_reference text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.store_refund_requests%rowtype;
  v_order public.store_orders%rowtype;
  v_refunded_before integer;
  v_refunded_total integer;
  v_next_order_status text;
begin
  if auth.uid() is null or not exists (
    select 1 from public.store_admins where user_id = auth.uid()
  ) then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if p_actual_amount_iqd is null or p_actual_amount_iqd <= 0
     or char_length(btrim(coalesce(p_manual_reference, ''))) not between 1 and 160 then
    raise exception 'أدخل مبلغ الاسترجاع ومرجعه بعد التحقق منه لدى Wayl.' using errcode = '22023';
  end if;

  select o.* into v_order
  from public.store_orders o
  join public.store_refund_requests r on r.order_id = o.id
  where r.id = p_request_id
  for update of o;
  if not found then
    raise exception 'لم يُعثر على طلب الاسترجاع.' using errcode = 'P0002';
  end if;

  select * into v_request
  from public.store_refund_requests
  where id = p_request_id
  for update;
  if v_request.status <> 'approved' then
    raise exception 'يجب اعتماد الطلب قبل تسجيل اكتمال المعالجة اليدوية.' using errcode = '22023';
  end if;

  select coalesce(sum(actual_amount_iqd), 0)::integer into v_refunded_before
  from public.store_refund_requests
  where order_id = v_order.id and status = 'completed';
  if p_actual_amount_iqd > v_order.total_iqd - v_refunded_before then
    raise exception 'يتجاوز المبلغ إجمالي ما دفعه المستخدم.' using errcode = '22023';
  end if;

  update public.store_refund_requests
  set status = 'completed',
      actual_amount_iqd = p_actual_amount_iqd,
      manual_reference = btrim(p_manual_reference),
      reviewed_by = coalesce(reviewed_by, auth.uid()),
      reviewed_at = coalesce(reviewed_at, now()),
      completed_at = now(),
      updated_at = now()
  where id = v_request.id;

  v_refunded_total := v_refunded_before + p_actual_amount_iqd;
  v_next_order_status := case
    when v_refunded_total >= v_order.total_iqd then 'refunded'
    else 'partially_refunded'
  end;
  update public.store_orders
  set status = v_next_order_status, updated_at = now()
  where id = v_order.id;

  if v_refunded_total >= v_order.total_iqd then
    update public.store_entitlements
    set status = 'revoked'
    where order_id = v_order.id and status <> 'revoked';
  end if;

  insert into public.store_refund_status_history (
    request_id, previous_status, new_status, actor_user_id, note
  ) values (
    v_request.id, v_request.status, 'completed', auth.uid(),
    'تم التحقق من المعالجة اليدوية في لوحة تاجر Wayl؛ المرجع محفوظ بالطلب.'
  );

  return jsonb_build_object(
    'id', v_request.id,
    'status', 'completed',
    'actual_amount_iqd', p_actual_amount_iqd,
    'order_status', v_next_order_status
  );
end;
$$;

revoke all on function public.submit_store_refund_request(uuid, text) from public;
revoke all on function public.get_store_refund_requests() from public;
revoke all on function public.review_store_refund_request(uuid, text, text) from public;
revoke all on function public.complete_store_refund_request(uuid, integer, text) from public;

grant execute on function public.submit_store_refund_request(uuid, text) to authenticated;
grant execute on function public.get_store_refund_requests() to authenticated;
grant execute on function public.review_store_refund_request(uuid, text, text) to authenticated;
grant execute on function public.complete_store_refund_request(uuid, integer, text) to authenticated;
