-- SARH — owner/admin coupon management.
-- Coupons discount orders only. They never grant licenses; activation codes and
-- paid-order entitlements remain the only licensing sources.

alter table public.store_coupons
  add column if not exists updated_at timestamptz not null default now();

create table if not exists public.store_coupon_events (
  id bigint generated always as identity primary key,
  code text not null references public.store_coupons (code) on delete cascade,
  actor uuid not null references auth.users (id) on delete restrict,
  action text not null check (action in ('created', 'updated', 'enabled', 'disabled')),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists store_coupon_events_code_time
  on public.store_coupon_events (code, created_at desc);
alter table public.store_coupon_events enable row level security;
revoke all on public.store_coupon_events from public, anon, authenticated;

create or replace function public.sarh_admin_list_coupons()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not exists (
    select 1 from public.store_admins where user_id = v_actor
  ) then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'code', c.code,
        'discount_type', c.discount_type,
        'discount_value', c.discount_value,
        'active', c.active,
        'valid_from', c.valid_from,
        'valid_until', c.valid_until,
        'min_subtotal_iqd', c.min_subtotal_iqd,
        'max_redemptions', c.max_redemptions,
        'redeemed_count', c.redeemed_count,
        'reserved_count', c.reserved_count,
        'created_at', c.created_at,
        'updated_at', c.updated_at,
        'products', coalesce((
          select jsonb_agg(p.product_slug order by p.product_slug)
          from public.store_coupon_products p
          where p.code = c.code
        ), '[]'::jsonb)
      )
      order by c.created_at desc
    )
    from public.store_coupons c
  ), '[]'::jsonb);
end;
$$;

create or replace function public.sarh_admin_save_coupon(
  p_code text,
  p_discount_type text,
  p_discount_value integer,
  p_active boolean,
  p_valid_from timestamptz default null,
  p_valid_until timestamptz default null,
  p_min_subtotal_iqd integer default 0,
  p_max_redemptions integer default null,
  p_products text[] default array[]::text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_products text[];
  v_existing public.store_coupons%rowtype;
  v_exists boolean := false;
  v_action text;
begin
  if v_actor is null or not exists (
    select 1 from public.store_admins where user_id = v_actor
  ) then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if v_code !~ '^[A-Z0-9][A-Z0-9_-]{2,39}$' then
    raise exception 'رمز الخصم يجب أن يكون 3 إلى 40 حرفاً لاتينياً أو رقماً أو شرطة.' using errcode = '22023';
  end if;
  if p_discount_type is null or p_discount_type not in ('percent', 'fixed') then
    raise exception 'نوع الخصم غير صالح.' using errcode = '22023';
  end if;
  if p_discount_type = 'percent' and (p_discount_value is null or p_discount_value not between 1 and 100) then
    raise exception 'نسبة الخصم يجب أن تكون بين 1 و100.' using errcode = '22023';
  end if;
  if p_discount_type = 'fixed' and (p_discount_value is null or p_discount_value < 1 or p_discount_value > 1000000) then
    raise exception 'مبلغ الخصم الثابت غير صالح.' using errcode = '22023';
  end if;
  if p_active is null then
    raise exception 'حدد حالة تفعيل الكود.' using errcode = '22023';
  end if;
  if coalesce(p_min_subtotal_iqd, 0) < 0 then
    raise exception 'الحد الأدنى للسلة غير صالح.' using errcode = '22023';
  end if;
  if p_max_redemptions is not null and p_max_redemptions < 1 then
    raise exception 'حد الاستخدام يجب أن يكون 1 على الأقل.' using errcode = '22023';
  end if;
  if p_valid_from is not null and p_valid_until is not null and p_valid_until <= p_valid_from then
    raise exception 'نهاية الصلاحية يجب أن تكون بعد بدايتها.' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct btrim(x)), array[]::text[])
  into v_products
  from unnest(coalesce(p_products, array[]::text[])) as x
  where btrim(x) <> '';

  if exists (
    select 1 from unnest(v_products) as selected(slug)
    where not exists (select 1 from public.store_products p where p.slug = selected.slug)
  ) then
    raise exception 'أحد المنتجات المحددة غير معروف.' using errcode = '22023';
  end if;

  select * into v_existing
  from public.store_coupons
  where code = v_code
  for update;
  v_exists := found;

  if v_exists then
    if p_max_redemptions is not null and p_max_redemptions < v_existing.redeemed_count then
      raise exception 'حد الاستخدام أقل من عدد الاستردادات المسجلة.' using errcode = '22023';
    end if;
    update public.store_coupons
    set discount_type = p_discount_type,
        discount_value = p_discount_value,
        active = p_active,
        valid_from = p_valid_from,
        valid_until = p_valid_until,
        min_subtotal_iqd = coalesce(p_min_subtotal_iqd, 0),
        max_redemptions = p_max_redemptions,
        updated_at = now()
    where code = v_code;
    v_action := case
      when p_active is distinct from v_existing.active then
        case when p_active then 'enabled' else 'disabled' end
      else 'updated'
    end;
  else
    insert into public.store_coupons (
      code, discount_type, discount_value, active, valid_from, valid_until,
      min_subtotal_iqd, max_redemptions
    ) values (
      v_code, p_discount_type, p_discount_value, p_active, p_valid_from, p_valid_until,
      coalesce(p_min_subtotal_iqd, 0), p_max_redemptions
    );
    v_action := 'created';
  end if;

  delete from public.store_coupon_products where code = v_code;
  if cardinality(v_products) > 0 then
    insert into public.store_coupon_products (code, product_slug)
    select v_code, p.slug from unnest(v_products) as p(slug);
  end if;

  insert into public.store_coupon_events (code, actor, action, detail)
  values (
    v_code, v_actor, v_action,
    jsonb_build_object(
      'discount_type', p_discount_type,
      'discount_value', p_discount_value,
      'active', p_active,
      'valid_from', p_valid_from,
      'valid_until', p_valid_until,
      'min_subtotal_iqd', coalesce(p_min_subtotal_iqd, 0),
      'max_redemptions', p_max_redemptions,
      'products', to_jsonb(v_products)
    )
  );

  return jsonb_build_object(
    'code', v_code,
    'discount_type', p_discount_type,
    'discount_value', p_discount_value,
    'active', p_active,
    'valid_from', p_valid_from,
    'valid_until', p_valid_until,
    'min_subtotal_iqd', coalesce(p_min_subtotal_iqd, 0),
    'max_redemptions', p_max_redemptions,
    'products', to_jsonb(v_products),
    'action', v_action
  );
end;
$$;

create or replace function public.sarh_admin_coupon_events(p_code text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_code text := nullif(upper(btrim(coalesce(p_code, ''))), '');
begin
  if v_actor is null or not exists (
    select 1 from public.store_admins where user_id = v_actor
  ) then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'code', e.code,
        'actor', e.actor,
        'action', e.action,
        'detail', e.detail,
        'created_at', e.created_at
      )
      order by e.created_at desc, e.id desc
    )
    from (
      select * from public.store_coupon_events
      where v_code is null or code = v_code
      order by created_at desc, id desc
      limit 100
    ) e
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.sarh_admin_list_coupons() from public, anon;
revoke all on function public.sarh_admin_save_coupon(text, text, integer, boolean, timestamptz, timestamptz, integer, integer, text[]) from public, anon;
revoke all on function public.sarh_admin_coupon_events(text) from public, anon;
grant execute on function public.sarh_admin_list_coupons() to authenticated;
grant execute on function public.sarh_admin_save_coupon(text, text, integer, boolean, timestamptz, timestamptz, integer, integer, text[]) to authenticated;
grant execute on function public.sarh_admin_coupon_events(text) to authenticated;
