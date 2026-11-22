create extension if not exists pgcrypto with schema extensions;

alter table public.store_coupons
  add column if not exists reserved_count integer not null default 0 check (reserved_count >= 0);

create table if not exists public.store_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.store_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  idempotency_key uuid not null,
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'cancelled', 'failed', 'refunded')),
  currency text not null default 'IQD' check (currency = 'IQD'),
  subtotal_iqd integer not null check (subtotal_iqd >= 0),
  discount_iqd integer not null default 0 check (discount_iqd >= 0),
  total_iqd integer not null check (total_iqd >= 1000),
  coupon_code text references public.store_coupons (code),
  wayl_reference_id text not null unique,
  wayl_link_id text unique,
  wayl_code text,
  wayl_status text,
  checkout_url text,
  checkout_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  unique (user_id, idempotency_key)
);

create index if not exists store_orders_user_created_idx
  on public.store_orders (user_id, created_at desc);
create index if not exists store_orders_status_created_idx
  on public.store_orders (status, created_at);

create table if not exists public.store_order_items (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.store_orders (id) on delete cascade,
  product_slug text not null references public.store_products (slug),
  label text not null,
  unit_price_iqd integer not null check (unit_price_iqd >= 0),
  quantity integer not null default 1 check (quantity = 1),
  unique (order_id, product_slug)
);

create table if not exists public.store_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete restrict,
  order_id uuid not null references public.store_orders (id) on delete restrict,
  product_slug text not null references public.store_products (slug),
  activation_code_hash text not null unique check (activation_code_hash ~ '^[0-9a-f]{64}$'),
  activation_code_ciphertext text not null,
  activation_code_iv text not null,
  activation_code_preview text not null check (char_length(activation_code_preview) between 4 and 8),
  status text not null default 'issued' check (status in ('issued', 'activated', 'revoked')),
  issued_at timestamptz not null default now(),
  activated_at timestamptz,
  unique (order_id, product_slug)
);

create index if not exists store_entitlements_user_idx
  on public.store_entitlements (user_id, issued_at desc);

create table if not exists public.store_site_visits (
  user_id uuid not null references auth.users (id) on delete cascade,
  visit_key uuid not null,
  visited_on date not null default (now() at time zone 'UTC')::date,
  first_seen_at timestamptz not null default now(),
  primary key (user_id, visit_key)
);

create table if not exists public.store_product_views (
  user_id uuid not null references auth.users (id) on delete cascade,
  product_slug text not null references public.store_products (slug),
  first_opened_at timestamptz not null default now(),
  primary key (user_id, product_slug)
);

create table if not exists public.store_product_interactions (
  user_id uuid not null references auth.users (id) on delete cascade,
  product_slug text not null references public.store_products (slug),
  event_type text not null check (event_type in ('details_tab', 'preview_tab', 'faq_open', 'checkout_click')),
  event_key text not null default '' check (char_length(event_key) <= 80),
  first_interacted_at timestamptz not null default now(),
  primary key (user_id, product_slug, event_type, event_key)
);

create table if not exists public.store_reviews (
  user_id uuid not null references auth.users (id) on delete cascade,
  product_slug text not null references public.store_products (slug),
  rating smallint not null check (rating between 1 and 5),
  comment text not null check (char_length(btrim(comment)) between 3 and 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, product_slug)
);

alter table public.store_admins enable row level security;
alter table public.store_orders enable row level security;
alter table public.store_order_items enable row level security;
alter table public.store_entitlements enable row level security;
alter table public.store_site_visits enable row level security;
alter table public.store_product_views enable row level security;
alter table public.store_product_interactions enable row level security;
alter table public.store_reviews enable row level security;

revoke all on public.store_admins, public.store_orders, public.store_order_items,
  public.store_entitlements, public.store_site_visits, public.store_product_views,
  public.store_product_interactions, public.store_reviews from anon, authenticated;
grant select on public.store_orders, public.store_order_items to authenticated;

drop policy if exists "Users read their own store orders" on public.store_orders;
create policy "Users read their own store orders"
  on public.store_orders for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users read their own store order items" on public.store_order_items;
create policy "Users read their own store order items"
  on public.store_order_items for select to authenticated
  using (exists (
    select 1 from public.store_orders o
    where o.id = order_id and o.user_id = (select auth.uid())
  ));

create or replace function public.record_store_visit(p_visit_key uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null or p_visit_key is null then
    return jsonb_build_object('recorded', false, 'reason', 'sign_in_required');
  end if;

  insert into public.store_site_visits (user_id, visit_key, visited_on)
  values (v_user_id, p_visit_key, (now() at time zone 'UTC')::date)
  on conflict (user_id, visit_key) do nothing;

  return jsonb_build_object('recorded', true);
end;
$$;

create or replace function public.record_store_product_view(p_product_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_inserted integer;
begin
  if v_user_id is null then
    return jsonb_build_object('recorded', false, 'reason', 'sign_in_required');
  end if;
  if not exists (
    select 1 from public.store_products
    where slug = p_product_slug and active
  ) then
    raise exception 'المنتج غير متاح.' using errcode = '22023';
  end if;

  insert into public.store_product_views (user_id, product_slug)
  values (v_user_id, p_product_slug)
  on conflict (user_id, product_slug) do nothing;
  get diagnostics v_inserted = row_count;
  return jsonb_build_object('recorded', v_inserted = 1);
end;
$$;

create or replace function public.record_store_product_interaction(
  p_product_slug text,
  p_event_type text,
  p_event_key text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_inserted integer;
begin
  if v_user_id is null then
    return jsonb_build_object('recorded', false, 'reason', 'sign_in_required');
  end if;
  if p_event_type not in ('details_tab', 'preview_tab', 'faq_open', 'checkout_click') then
    raise exception 'نوع التفاعل غير مسموح.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_event_key, '')) > 80 then
    raise exception 'قيمة التفاعل طويلة.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.store_products
    where slug = p_product_slug and active
  ) then
    raise exception 'المنتج غير متاح.' using errcode = '22023';
  end if;

  insert into public.store_product_interactions (user_id, product_slug, event_type, event_key)
  values (v_user_id, p_product_slug, p_event_type, coalesce(p_event_key, ''))
  on conflict (user_id, product_slug, event_type, event_key) do nothing;
  get diagnostics v_inserted = row_count;
  return jsonb_build_object('recorded', v_inserted = 1);
end;
$$;

create or replace function public.get_public_store_product_stats(p_product_slug text default null)
returns table (
  product_slug text,
  open_count bigint,
  interaction_count bigint,
  rating_average numeric,
  review_count bigint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    p.slug,
    (select count(*) from public.store_product_views v where v.product_slug = p.slug),
    (select count(*) from public.store_product_interactions i where i.product_slug = p.slug),
    coalesce((select round(avg(r.rating)::numeric, 1)
              from public.store_reviews r
              where r.product_slug = p.slug and r.status = 'approved'), 0::numeric),
    (select count(*) from public.store_reviews r
     where r.product_slug = p.slug and r.status = 'approved')
  from public.store_products p
  where p.active and (p_product_slug is null or p.slug = p_product_slug)
  order by p.slug;
$$;

create or replace function public.get_approved_store_reviews(p_product_slug text)
returns table (rating smallint, comment text, created_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.rating, r.comment, r.created_at
  from public.store_reviews r
  join public.store_products p on p.slug = r.product_slug and p.active
  where r.product_slug = p_product_slug and r.status = 'approved'
  order by r.created_at desc
  limit 50;
$$;

create or replace function public.submit_store_review(
  p_product_slug text,
  p_rating smallint,
  p_comment text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'سجّل الدخول لإرسال تقييم.' using errcode = '42501';
  end if;
  if p_rating not between 1 and 5 or char_length(btrim(coalesce(p_comment, ''))) not between 3 and 1000 then
    raise exception 'أدخل تقييماً من نجمة إلى خمس ونصاً من 3 إلى 1000 حرف.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.store_entitlements e
    join public.store_orders o on o.id = e.order_id and o.status = 'paid'
    where e.user_id = v_user_id
      and e.product_slug = p_product_slug
      and e.status in ('issued', 'activated')
  ) then
    raise exception 'يمكن التقييم بعد شراء المنتج.' using errcode = '42501';
  end if;

  insert into public.store_reviews (user_id, product_slug, rating, comment, status)
  values (v_user_id, p_product_slug, p_rating, btrim(p_comment), 'pending')
  on conflict (user_id, product_slug)
  do update set rating = excluded.rating,
                comment = excluded.comment,
                status = 'pending',
                updated_at = now();

  return jsonb_build_object('submitted', true, 'status', 'pending');
end;
$$;

create or replace function public.create_store_order(
  p_user_id uuid,
  p_product_slugs text[],
  p_coupon_code text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_products text[];
  v_all_products text[] := array['darb', 'dhura', 'khizana', 'mihwer', 'myschool'];
  v_product_count integer;
  v_subtotal integer;
  v_discount integer := 0;
  v_total integer;
  v_code text := nullif(upper(btrim(coalesce(p_coupon_code, ''))), '');
  v_coupon public.store_coupons%rowtype;
  v_order public.store_orders%rowtype;
  v_order_id uuid;
  v_reference_id text;
  v_items jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'الطلب غير مصرح به.' using errcode = '42501';
  end if;
  if p_user_id is null or p_idempotency_key is null then
    raise exception 'بيانات الطلب غير مكتملة.' using errcode = '22023';
  end if;
  with expired as (
    update public.store_orders
    set status = 'cancelled', updated_at = now()
    where status = 'pending' and checkout_expires_at <= now()
    returning coupon_code
  ), released as (
    select coupon_code, count(*)::integer as amount
    from expired
    where coupon_code is not null
    group by coupon_code
  )
  update public.store_coupons c
  set reserved_count = greatest(0, c.reserved_count - released.amount)
  from released
  where c.code = released.coupon_code;

  perform pg_advisory_xact_lock(hashtext(p_user_id::text || p_idempotency_key::text));
  select * into v_order
  from public.store_orders
  where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then
    select coalesce(jsonb_agg(jsonb_build_object(
      'product_slug', i.product_slug,
      'label', i.label,
      'unit_price_iqd', i.unit_price_iqd,
      'quantity', i.quantity
    ) order by i.label), '[]'::jsonb)
    into v_items
    from public.store_order_items i where i.order_id = v_order.id;
    return jsonb_build_object(
      'id', v_order.id,
      'reference_id', v_order.wayl_reference_id,
      'status', v_order.status,
      'checkout_url', v_order.checkout_url,
      'subtotal_iqd', v_order.subtotal_iqd,
      'discount_iqd', v_order.discount_iqd,
      'total_iqd', v_order.total_iqd,
      'coupon_code', v_order.coupon_code,
      'items', v_items
    );
  end if;

  if coalesce(cardinality(p_product_slugs), 0) = 0 then
    raise exception 'اختر منتجاً واحداً على الأقل.' using errcode = '22023';
  end if;
  if cardinality(p_product_slugs) <> (
    select count(distinct btrim(s)) from unnest(p_product_slugs) as input(s) where btrim(s) <> ''
  ) then
    raise exception 'قائمة المنتجات تحتوي على تكرار أو قيمة فارغة.' using errcode = '22023';
  end if;
  select array_agg(distinct btrim(s) order by btrim(s))
  into v_products
  from unnest(p_product_slugs) as input(s)
  where btrim(s) <> '';

  if cardinality(v_products) = cardinality(v_all_products)
     and v_products @> v_all_products then
    v_products := array['bundle'];
  elsif 'bundle' = any(v_products) and cardinality(v_products) > 1 then
    raise exception 'لا يمكن جمع الباقة مع منتجات منفردة.' using errcode = '22023';
  end if;

  select count(*), coalesce(sum(price_iqd), 0)
  into v_product_count, v_subtotal
  from public.store_products
  where slug = any(v_products) and active;
  if v_product_count <> cardinality(v_products) then
    raise exception 'تعذّر التحقق من المنتجات المحددة.' using errcode = '22023';
  end if;

  if v_code is not null then
    select * into v_coupon
    from public.store_coupons
    where code = v_code
    for update;
    if not found or not v_coupon.active then
      raise exception 'كود الخصم غير صالح أو غير مفعّل.' using errcode = '22023';
    end if;
    if (v_coupon.valid_from is not null and v_coupon.valid_from > now())
       or (v_coupon.valid_until is not null and v_coupon.valid_until <= now())
       or v_subtotal < v_coupon.min_subtotal_iqd
       or (v_coupon.max_redemptions is not null and v_coupon.redeemed_count + v_coupon.reserved_count >= v_coupon.max_redemptions) then
      raise exception 'كود الخصم منتهي أو لا ينطبق على السلة.' using errcode = '22023';
    end if;
    if exists (select 1 from public.store_coupon_products where code = v_code)
       and exists (
         select 1
         from unnest(v_products) as selected(product_slug)
         where not exists (
           select 1 from public.store_coupon_products cp
           where cp.code = v_code and cp.product_slug = selected.product_slug
         )
       ) then
      raise exception 'كود الخصم لا ينطبق على كل المنتجات المحددة.' using errcode = '22023';
    end if;
    v_discount := case
      when v_coupon.discount_type = 'percent'
        then floor(v_subtotal * least(v_coupon.discount_value, 100)::numeric / 100)::integer
      else least(v_subtotal, v_coupon.discount_value)
    end;
  end if;
  v_total := greatest(0, v_subtotal - v_discount);
  if v_total < 1000 then
    raise exception 'قيمة الدفع أقل من الحد الأدنى لـWayl.' using errcode = '22023';
  end if;

  v_order_id := gen_random_uuid();
  v_reference_id := 'SARH-' || upper(replace(v_order_id::text, '-', ''));
  insert into public.store_orders (
    id, user_id, idempotency_key, status, subtotal_iqd, discount_iqd, total_iqd,
    coupon_code, wayl_reference_id, checkout_expires_at
  ) values (
    v_order_id, p_user_id, p_idempotency_key, 'pending', v_subtotal, v_discount, v_total,
    v_code, v_reference_id, now() + interval '24 hours'
  );
  insert into public.store_order_items (order_id, product_slug, label, unit_price_iqd)
  select v_order_id, p.slug,
    case p.slug
      when 'khizana' then 'خِزانة'
      when 'dhura' then 'ذُرى'
      when 'darb' then 'دَرْب'
      when 'mihwer' then 'مِحوَر'
      when 'myschool' then 'نظام درجاتي'
      when 'bundle' then 'الباقة الكاملة'
      else p.slug
    end,
    p.price_iqd
  from public.store_products p
  where p.slug = any(v_products) and p.active;

  if v_code is not null then
    update public.store_coupons
    set reserved_count = reserved_count + 1
    where code = v_code;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_slug', i.product_slug,
    'label', i.label,
    'unit_price_iqd', i.unit_price_iqd,
    'quantity', i.quantity
  ) order by i.label), '[]'::jsonb)
  into v_items
  from public.store_order_items i where i.order_id = v_order_id;
  return jsonb_build_object(
    'id', v_order_id,
    'reference_id', v_reference_id,
    'status', 'pending',
    'subtotal_iqd', v_subtotal,
    'discount_iqd', v_discount,
    'total_iqd', v_total,
    'coupon_code', v_code,
    'items', v_items
  );
end;
$$;

create or replace function public.cancel_store_order(p_order_id uuid, p_reason text default 'failed')
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_coupon_code text;
  v_updated integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'الطلب غير مصرح به.' using errcode = '42501';
  end if;
  if p_reason not in ('cancelled', 'failed') then
    raise exception 'حالة الإلغاء غير صالحة.' using errcode = '22023';
  end if;

  update public.store_orders
  set status = p_reason, updated_at = now()
  where id = p_order_id and status = 'pending'
  returning coupon_code into v_coupon_code;
  get diagnostics v_updated = row_count;
  if v_updated = 1 and v_coupon_code is not null then
    update public.store_coupons
    set reserved_count = greatest(0, reserved_count - 1)
    where code = v_coupon_code;
  end if;
  return v_updated = 1;
end;
$$;

create or replace function public.refund_store_order(p_reference_id text, p_wayl_status text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.store_orders%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'الطلب غير مصرح به.' using errcode = '42501';
  end if;
  if p_wayl_status <> 'Returned' then
    raise exception 'حالة الاسترداد غير مؤكدة.' using errcode = '22023';
  end if;
  select * into v_order
  from public.store_orders
  where wayl_reference_id = p_reference_id
  for update;
  if not found then
    raise exception 'لم يُعثر على الطلب.' using errcode = 'P0002';
  end if;
  if v_order.status = 'refunded' then
    return jsonb_build_object('refunded', true, 'duplicate', true);
  end if;
  if v_order.status <> 'paid' then
    return jsonb_build_object('refunded', false, 'reason', 'order_not_paid');
  end if;

  update public.store_orders
  set status = 'refunded', wayl_status = p_wayl_status, updated_at = now()
  where id = v_order.id;
  update public.store_entitlements
  set status = 'revoked'
  where order_id = v_order.id and status <> 'revoked';
  if v_order.coupon_code is not null then
    update public.store_coupons
    set redeemed_count = greatest(0, redeemed_count - 1)
    where code = v_order.coupon_code;
  end if;
  return jsonb_build_object('refunded', true, 'duplicate', false);
end;
$$;

create or replace function public.complete_store_order(
  p_reference_id text,
  p_wayl_link_id text,
  p_wayl_code text,
  p_wayl_status text,
  p_total_iqd integer,
  p_currency text,
  p_completed_at timestamptz,
  p_entitlements jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_order public.store_orders%rowtype;
  v_expected integer;
  v_received integer;
  v_expected_slugs text[];
  v_coupon_code text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'الطلب غير مصرح به.' using errcode = '42501';
  end if;
  select * into v_order
  from public.store_orders
  where wayl_reference_id = p_reference_id
  for update;
  if not found then
    raise exception 'لم يُعثر على الطلب.' using errcode = 'P0002';
  end if;
  if v_order.status = 'paid' then
    return jsonb_build_object('completed', true, 'duplicate', true, 'order_id', v_order.id);
  end if;
  if v_order.status <> 'pending'
     or p_wayl_status <> 'Complete'
     or p_currency <> 'IQD'
     or p_total_iqd <> v_order.total_iqd
     or p_completed_at is null then
    raise exception 'بيانات الدفع لا تطابق الطلب المعلّق.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.store_order_items
    where order_id = v_order.id and product_slug = 'bundle'
  ) then
    v_expected_slugs := array['darb', 'dhura', 'khizana', 'mihwer', 'myschool']::text[];
  else
    select array_agg(product_slug)
    into v_expected_slugs
    from public.store_order_items
    where order_id = v_order.id;
  end if;
  v_expected := coalesce(cardinality(v_expected_slugs), 0);
  select count(distinct e ->> 'product_slug')
  into v_received
  from jsonb_array_elements(coalesce(p_entitlements, '[]'::jsonb)) as e;
  if v_received <> v_expected
     or exists (
       select 1
       from unnest(v_expected_slugs) as expected(product_slug)
       where not exists (
         select 1 from jsonb_array_elements(coalesce(p_entitlements, '[]'::jsonb)) as e
         where e ->> 'product_slug' = expected.product_slug
       )
     )
     or exists (
       select 1
       from jsonb_array_elements(coalesce(p_entitlements, '[]'::jsonb)) as e
       where not (e ->> 'product_slug' = any(v_expected_slugs))
     )
     or exists (
       select 1
       from jsonb_array_elements(coalesce(p_entitlements, '[]'::jsonb)) as e
       where coalesce(e ->> 'product_slug', '') = ''
          or coalesce(e ->> 'activation_code_hash', '') !~ '^[0-9a-f]{64}$'
          or coalesce(e ->> 'activation_code_ciphertext', '') = ''
          or coalesce(e ->> 'activation_code_iv', '') = ''
          or coalesce(e ->> 'activation_code_preview', '') = ''
     ) then
    raise exception 'بيانات أكواد التفعيل غير مكتملة.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(coalesce(p_entitlements, '[]'::jsonb)) as e
    where not exists (
      select 1 from public.store_products p
      where p.slug = e ->> 'product_slug' and p.active and p.slug <> 'bundle'
    )
  ) then
    raise exception 'كود تفعيل لمنتج غير صالح.' using errcode = '22023';
  end if;

  update public.store_orders
  set status = 'paid',
      wayl_link_id = p_wayl_link_id,
      wayl_code = p_wayl_code,
      wayl_status = p_wayl_status,
      paid_at = p_completed_at,
      updated_at = now()
  where id = v_order.id;

  if v_order.coupon_code is not null then
    update public.store_coupons
    set reserved_count = greatest(0, reserved_count - 1),
        redeemed_count = redeemed_count + 1
    where code = v_order.coupon_code;
  end if;

  insert into public.store_entitlements (
    user_id, order_id, product_slug, activation_code_hash,
    activation_code_ciphertext, activation_code_iv, activation_code_preview
  )
  select v_order.user_id, v_order.id, e ->> 'product_slug',
         e ->> 'activation_code_hash', e ->> 'activation_code_ciphertext',
         e ->> 'activation_code_iv', e ->> 'activation_code_preview'
  from jsonb_array_elements(p_entitlements) as e
  on conflict (order_id, product_slug) do nothing;

  return jsonb_build_object('completed', true, 'duplicate', false, 'order_id', v_order.id);
end;
$$;

create or replace function public.redeem_store_activation_code(p_code text, p_product_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_hash text;
  v_entitlement public.store_entitlements%rowtype;
begin
  if v_user_id is null then
    raise exception 'سجّل الدخول أولاً.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_code, ''))) < 12 then
    return jsonb_build_object('valid', false, 'message', 'تحقق من رمز التفعيل وأعد المحاولة.');
  end if;
  v_hash := encode(extensions.digest(
    convert_to(regexp_replace(upper(btrim(p_code)), '[^A-Z0-9]', '', 'g'), 'UTF8'),
    'sha256'
  ), 'hex');
  select * into v_entitlement
  from public.store_entitlements
  where activation_code_hash = v_hash
  for update;
  if not found or v_entitlement.product_slug <> p_product_slug then
    return jsonb_build_object('valid', false, 'message', 'الرمز لا يطابق هذا المنتج.');
  end if;
  if v_entitlement.user_id <> v_user_id then
    return jsonb_build_object('valid', false, 'message', 'هذا الرمز مرتبط بحساب آخر.');
  end if;
  if v_entitlement.status = 'revoked' then
    return jsonb_build_object('valid', false, 'message', 'تم إلغاء هذا الرمز.');
  end if;
  update public.store_entitlements
  set status = 'activated', activated_at = coalesce(activated_at, now())
  where id = v_entitlement.id;
  return jsonb_build_object('valid', true, 'product_slug', p_product_slug, 'activated_at', coalesce(v_entitlement.activated_at, now()));
end;
$$;

create or replace function public.moderate_store_review(
  p_user_id uuid,
  p_product_slug text,
  p_status text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.store_admins where user_id = auth.uid()
  ) then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if p_status not in ('approved', 'rejected') then
    raise exception 'حالة المراجعة غير صالحة.' using errcode = '22023';
  end if;
  update public.store_reviews
  set status = p_status, updated_at = now()
  where user_id = p_user_id and product_slug = p_product_slug;
  return found;
end;
$$;

create or replace function public.get_store_admin_analytics()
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
  return jsonb_build_object(
    'accounts', (select count(*) from public.profiles),
    'visit_sessions', (select count(*) from public.store_site_visits),
    'visits_today', (select count(*) from public.store_site_visits where visited_on = (now() at time zone 'UTC')::date),
    'accounts_visited_today', (select count(distinct user_id) from public.store_site_visits where visited_on = (now() at time zone 'UTC')::date),
    'product_opens', (select count(*) from public.store_product_views),
    'interactions', (select count(*) from public.store_product_interactions),
    'orders_total', (select count(*) from public.store_orders),
    'orders_paid', (select count(*) from public.store_orders where status = 'paid'),
    'orders_pending', (select count(*) from public.store_orders where status = 'pending'),
    'revenue_iqd', (select coalesce(sum(total_iqd), 0) from public.store_orders where status = 'paid'),
    'licenses_issued', (select count(*) from public.store_entitlements where status <> 'revoked'),
    'reviews_pending', (select count(*) from public.store_reviews where status = 'pending'),
    'reviews_approved', (select count(*) from public.store_reviews where status = 'approved'),
    'pending_review_items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', pending.user_id,
        'product_slug', pending.product_slug,
        'rating', pending.rating,
        'comment', pending.comment,
        'created_at', pending.created_at
      ) order by pending.created_at desc)
      from (
        select user_id, product_slug, rating, comment, created_at
        from public.store_reviews
        where status = 'pending'
        order by created_at desc
        limit 50
      ) pending
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_slug', s.product_slug,
        'open_count', s.open_count,
        'interaction_count', s.interaction_count,
        'rating_average', s.rating_average,
        'review_count', s.review_count
      ) order by s.product_slug)
      from public.get_public_store_product_stats() s
      where s.product_slug <> 'bundle'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.record_store_visit(uuid) from public;
revoke all on function public.record_store_product_view(text) from public;
revoke all on function public.record_store_product_interaction(text, text, text) from public;
revoke all on function public.get_public_store_product_stats(text) from public;
revoke all on function public.get_approved_store_reviews(text) from public;
revoke all on function public.submit_store_review(text, smallint, text) from public;
revoke all on function public.create_store_order(uuid, text[], text, uuid) from public;
revoke all on function public.cancel_store_order(uuid, text) from public;
revoke all on function public.refund_store_order(text, text) from public;
revoke all on function public.complete_store_order(text, text, text, text, integer, text, timestamptz, jsonb) from public;
revoke all on function public.redeem_store_activation_code(text, text) from public;
revoke all on function public.moderate_store_review(uuid, text, text) from public;
revoke all on function public.get_store_admin_analytics() from public;

grant execute on function public.record_store_visit(uuid) to authenticated;
grant execute on function public.record_store_product_view(text) to authenticated;
grant execute on function public.record_store_product_interaction(text, text, text) to authenticated;
grant execute on function public.get_public_store_product_stats(text) to anon, authenticated;
grant execute on function public.get_approved_store_reviews(text) to anon, authenticated;
grant execute on function public.submit_store_review(text, smallint, text) to authenticated;
grant execute on function public.redeem_store_activation_code(text, text) to authenticated;
grant execute on function public.moderate_store_review(uuid, text, text) to authenticated;
grant execute on function public.get_store_admin_analytics() to authenticated;
grant execute on function public.create_store_order(uuid, text[], text, uuid) to service_role;
grant execute on function public.cancel_store_order(uuid, text) to service_role;
grant execute on function public.refund_store_order(text, text) to service_role;
grant execute on function public.complete_store_order(text, text, text, text, integer, text, timestamptz, jsonb) to service_role;
