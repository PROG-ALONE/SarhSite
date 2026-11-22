create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (char_length(username) between 2 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant insert (id, username), update (id, username) on public.profiles to authenticated;

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists "Users can create their own profile" on public.profiles;
create policy "Users can create their own profile"
  on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create or replace function public.create_store_profile()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  requested_username text;
begin
  requested_username := nullif(btrim(new.raw_user_meta_data ->> 'username'), '');
  if requested_username is null or char_length(requested_username) < 2 or char_length(requested_username) > 60 then
    requested_username := 'مستخدم';
  end if;

  insert into public.profiles (id, username)
  values (new.id, requested_username)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists sarh_create_store_profile on auth.users;
create trigger sarh_create_store_profile
  after insert on auth.users
  for each row execute function public.create_store_profile();

create table if not exists public.store_products (
  slug text primary key,
  price_iqd integer not null check (price_iqd >= 0),
  active boolean not null default true
);
alter table public.store_products enable row level security;
revoke all on public.store_products from anon, authenticated;

insert into public.store_products (slug, price_iqd, active)
values
  ('khizana', 45000, true),
  ('dhura', 35000, true),
  ('darb', 40000, true),
  ('mihwer', 17500, true),
  ('myschool', 25000, true),
  ('bundle', 115000, true)
on conflict (slug) do update
set price_iqd = excluded.price_iqd,
    active = excluded.active;

create table if not exists public.store_coupons (
  code text primary key check (code = upper(btrim(code))),
  discount_type text not null check (discount_type in ('percent', 'fixed')),
  discount_value integer not null check (discount_value > 0),
  active boolean not null default false,
  valid_from timestamptz,
  valid_until timestamptz,
  min_subtotal_iqd integer not null default 0 check (min_subtotal_iqd >= 0),
  max_redemptions integer check (max_redemptions is null or max_redemptions > 0),
  redeemed_count integer not null default 0 check (redeemed_count >= 0),
  created_at timestamptz not null default now()
);
alter table public.store_coupons enable row level security;
revoke all on public.store_coupons from anon, authenticated;

create table if not exists public.store_coupon_products (
  code text not null references public.store_coupons (code) on delete cascade,
  product_slug text not null references public.store_products (slug) on delete cascade,
  primary key (code, product_slug)
);
alter table public.store_coupon_products enable row level security;
revoke all on public.store_coupon_products from anon, authenticated;

create or replace function public.validate_store_coupon(p_code text, p_products text[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_products text[];
  v_product_count integer;
  v_subtotal integer;
  v_coupon public.store_coupons%rowtype;
  v_discount integer;
begin
  if v_code = '' then
    return jsonb_build_object('valid', false, 'message', 'اكتب كود الخصم أولاً.');
  end if;

  select array_agg(distinct btrim(product_slug))
  into v_products
  from unnest(coalesce(p_products, array[]::text[])) as products(product_slug)
  where btrim(product_slug) <> '';

  if coalesce(cardinality(v_products), 0) = 0 then
    return jsonb_build_object('valid', false, 'message', 'اختر منتجاً واحداً على الأقل.');
  end if;

  select count(*), coalesce(sum(price_iqd), 0)
  into v_product_count, v_subtotal
  from public.store_products
  where slug = any(v_products) and active;

  if v_product_count <> cardinality(v_products) then
    return jsonb_build_object('valid', false, 'message', 'تعذّر التحقق من المنتجات المحددة.');
  end if;

  select *
  into v_coupon
  from public.store_coupons
  where code = v_code;

  if not found or not v_coupon.active then
    return jsonb_build_object('valid', false, 'message', 'كود الخصم غير صالح أو غير مفعّل.');
  end if;
  if v_coupon.valid_from is not null and v_coupon.valid_from > now() then
    return jsonb_build_object('valid', false, 'message', 'لم يبدأ تفعيل هذا الكود بعد.');
  end if;
  if v_coupon.valid_until is not null and v_coupon.valid_until <= now() then
    return jsonb_build_object('valid', false, 'message', 'انتهت صلاحية كود الخصم.');
  end if;
  if v_coupon.max_redemptions is not null and v_coupon.redeemed_count >= v_coupon.max_redemptions then
    return jsonb_build_object('valid', false, 'message', 'اكتمل عدد مرات استخدام هذا الكود.');
  end if;
  if v_subtotal < v_coupon.min_subtotal_iqd then
    return jsonb_build_object('valid', false, 'message', 'السلة لا تحقق الحد الأدنى لهذا الكود.');
  end if;
  if exists (select 1 from public.store_coupon_products where code = v_code)
    and exists (
      select 1
      from unnest(v_products) as selected(product_slug)
      where not exists (
        select 1
        from public.store_coupon_products
        where code = v_code and product_slug = selected.product_slug
      )
    ) then
    return jsonb_build_object('valid', false, 'message', 'هذا الكود لا ينطبق على كل المنتجات المحددة.');
  end if;

  v_discount := case
    when v_coupon.discount_type = 'percent'
      then floor(v_subtotal * least(v_coupon.discount_value, 100)::numeric / 100)::integer
    else least(v_subtotal, v_coupon.discount_value)
  end;

  return jsonb_build_object(
    'valid', true,
    'code', v_code,
    'subtotal_iqd', v_subtotal,
    'discount_iqd', v_discount,
    'total_iqd', greatest(0, v_subtotal - v_discount)
  );
end;
$$;

revoke all on function public.validate_store_coupon(text, text[]) from public;
grant execute on function public.validate_store_coupon(text, text[]) to anon, authenticated;
