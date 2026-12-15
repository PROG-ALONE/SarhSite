-- SARH — platform administration (products, page sections, users/roles, settings, audit).
-- Authorization is enforced server-side via store_admins / platform_user_roles.

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
create table if not exists public.platform_roles (
  slug text primary key check (slug ~ '^[a-z][a-z0-9_-]{1,31}$'),
  name text not null,
  description text not null default '',
  created_at timestamptz not null default now()
);
insert into public.platform_roles (slug, name, description) values
  ('owner', 'مالك', 'صلاحيات كاملة وإدارة المستخدمين والأدوار'),
  ('admin', 'مدير', 'إدارة المحتوى والإعدادات والتدقيق'),
  ('editor', 'محرر', 'تعديل المنتجات وأقسام الصفحات'),
  ('viewer', 'مشاهد', 'قراءة لوحة الإدارة فقط')
on conflict (slug) do nothing;

create table if not exists public.platform_user_roles (
  user_id uuid not null references auth.users (id) on delete cascade,
  role_slug text not null references public.platform_roles (slug) on delete restrict,
  granted_by uuid references auth.users (id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role_slug)
);
create index if not exists platform_user_roles_role_idx on public.platform_user_roles (role_slug);

-- backfill existing store admins as owners
insert into public.platform_user_roles (user_id, role_slug, granted_by)
select user_id, 'owner', user_id from public.store_admins
on conflict (user_id, role_slug) do nothing;

alter table public.platform_roles enable row level security;
alter table public.platform_user_roles enable row level security;
revoke all on public.platform_roles from public, anon, authenticated;
revoke all on public.platform_user_roles from public, anon, authenticated;
grant select on public.platform_roles to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Products (marketing + store sync)
-- ---------------------------------------------------------------------------
create table if not exists public.platform_products (
  slug text primary key check (slug ~ '^[a-z][a-z0-9_-]{1,31}$'),
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '',
  price_iqd integer not null check (price_iqd >= 0),
  active boolean not null default true,
  featured boolean not null default false,
  sort_order integer not null default 0,
  image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.platform_products enable row level security;
revoke all on public.platform_products from public, anon, authenticated;
create policy "public read active platform products"
  on public.platform_products for select to anon, authenticated
  using (active = true);

-- seed from store_products if present
insert into public.platform_products (slug, name, price_iqd, active)
select slug, slug, price_iqd, active from public.store_products
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------------
-- Page sections
-- ---------------------------------------------------------------------------
create table if not exists public.platform_page_sections (
  id uuid primary key default gen_random_uuid(),
  page_slug text not null check (char_length(page_slug) between 1 and 60),
  section_key text not null check (char_length(section_key) between 1 and 60),
  title text not null default '',
  body text not null default '',
  sort_order integer not null default 0,
  visible boolean not null default true,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (page_slug, section_key)
);
create index if not exists platform_page_sections_page_idx
  on public.platform_page_sections (page_slug, sort_order);
alter table public.platform_page_sections enable row level security;
revoke all on public.platform_page_sections from public, anon, authenticated;
create policy "public read visible platform sections"
  on public.platform_page_sections for select to anon, authenticated
  using (visible = true);

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
create table if not exists public.platform_settings (
  key text primary key check (key ~ '^[a-z][a-z0-9_.-]{1,79}$'),
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------
create table if not exists public.platform_audit_log (
  id bigint generated always as identity primary key,
  actor uuid references auth.users (id) on delete set null,
  action text not null check (char_length(action) between 1 and 80),
  entity_type text not null check (char_length(entity_type) between 1 and 60),
  entity_id text not null default '',
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists platform_audit_log_time_idx
  on public.platform_audit_log (created_at desc);
alter table public.platform_audit_log enable row level security;
revoke all on public.platform_audit_log from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helper: is platform admin
-- ---------------------------------------------------------------------------
create or replace function public.sarh_is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid) is not null
    and (
      exists (select 1 from public.store_admins where user_id = auth.uid())
      or exists (select 1 from public.platform_user_roles
                 where user_id = auth.uid() and role_slug in ('owner', 'admin'))
    );
$$;
revoke all on function public.sarh_is_platform_admin() from public, anon;
grant execute on function public.sarh_is_platform_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- Products RPCs
-- ---------------------------------------------------------------------------
create or replace function public.sarh_admin_list_products()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'slug', p.slug,
      'name', p.name,
      'description', p.description,
      'price_iqd', p.price_iqd,
      'active', p.active,
      'featured', p.featured,
      'sort_order', p.sort_order,
      'image_url', p.image_url,
      'created_at', p.created_at,
      'updated_at', p.updated_at
    ) order by p.sort_order, p.slug)
    from public.platform_products p
  ), '[]'::jsonb);
end;
$$;

create or replace function public.sarh_admin_save_product(
  p_slug text,
  p_name text,
  p_description text default '',
  p_price_iqd integer default 0,
  p_active boolean default true,
  p_featured boolean default false,
  p_sort_order integer default 0,
  p_image_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_existing boolean;
  v_action text;
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if v_slug !~ '^[a-z][a-z0-9_-]{1,31}$' then
    raise exception 'معرّف المنتج غير صالح.' using errcode = '22023';
  end if;
  if p_name is null or char_length(btrim(p_name)) < 1 or char_length(btrim(p_name)) > 120 then
    raise exception 'اسم المنتج غير صالح.' using errcode = '22023';
  end if;
  if p_price_iqd is null or p_price_iqd < 0 or p_price_iqd > 10000000 then
    raise exception 'سعر المنتج غير صالح.' using errcode = '22023';
  end if;
  if p_active is null or p_featured is null then
    raise exception 'حالة المنتج غير صالحة.' using errcode = '22023';
  end if;

  select exists(select 1 from public.platform_products where slug = v_slug) into v_existing;
  if v_existing then
    update public.platform_products
    set name = btrim(p_name),
        description = coalesce(p_description, ''),
        price_iqd = p_price_iqd,
        active = p_active,
        featured = p_featured,
        sort_order = coalesce(p_sort_order, 0),
        image_url = nullif(btrim(coalesce(p_image_url, '')), ''),
        updated_at = now()
    where slug = v_slug;
    v_action := 'updated';
  else
    insert into public.platform_products (slug, name, description, price_iqd, active, featured, sort_order, image_url)
    values (v_slug, btrim(p_name), coalesce(p_description, ''), p_price_iqd, p_active, p_featured, coalesce(p_sort_order, 0),
            nullif(btrim(coalesce(p_image_url, '')), ''));
    v_action := 'created';
  end if;

  -- sync store_products
  insert into public.store_products (slug, price_iqd, active)
  values (v_slug, p_price_iqd, p_active)
  on conflict (slug) do update
  set price_iqd = excluded.price_iqd, active = excluded.active;

  insert into public.platform_audit_log (actor, action, entity_type, entity_id, detail)
  values (v_actor, v_action, 'product', v_slug,
          jsonb_build_object('name', btrim(p_name), 'price_iqd', p_price_iqd, 'active', p_active));

  return jsonb_build_object('slug', v_slug, 'action', v_action);
end;
$$;

create or replace function public.sarh_admin_delete_product(p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_slug text := lower(btrim(coalesce(p_slug, '')));
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if not exists(select 1 from public.platform_products where slug = v_slug) then
    raise exception 'المنتج غير موجود.' using errcode = '22023';
  end if;
  delete from public.platform_products where slug = v_slug;
  insert into public.platform_audit_log (actor, action, entity_type, entity_id, detail)
  values (v_actor, 'deleted', 'product', v_slug, '{}'::jsonb);
  return jsonb_build_object('slug', v_slug, 'deleted', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Page sections RPCs
-- ---------------------------------------------------------------------------
create or replace function public.sarh_admin_list_sections(p_page text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_page text := nullif(btrim(coalesce(p_page, '')), '');
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id,
      'page_slug', s.page_slug,
      'section_key', s.section_key,
      'title', s.title,
      'body', s.body,
      'sort_order', s.sort_order,
      'visible', s.visible,
      'updated_at', s.updated_at
    ) order by s.page_slug, s.sort_order, s.section_key)
    from public.platform_page_sections s
    where v_page is null or s.page_slug = v_page
  ), '[]'::jsonb);
end;
$$;

create or replace function public.sarh_admin_save_section(
  p_page text,
  p_key text,
  p_title text default '',
  p_body text default '',
  p_sort_order integer default 0,
  p_visible boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_page text := btrim(coalesce(p_page, ''));
  v_key text := btrim(coalesce(p_key, ''));
  v_id uuid;
  v_action text;
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if char_length(v_page) < 1 or char_length(v_page) > 60 then
    raise exception 'معرّف الصفحة غير صالح.' using errcode = '22023';
  end if;
  if char_length(v_key) < 1 or char_length(v_key) > 60 then
    raise exception 'معرّف القسم غير صالح.' using errcode = '22023';
  end if;
  if p_visible is null then
    raise exception 'حالة الظهور غير صالحة.' using errcode = '22023';
  end if;

  insert into public.platform_page_sections (page_slug, section_key, title, body, sort_order, visible, updated_by, updated_at)
  values (v_page, v_key, coalesce(p_title, ''), coalesce(p_body, ''), coalesce(p_sort_order, 0), p_visible, v_actor, now())
  on conflict (page_slug, section_key) do update
  set title = excluded.title,
      body = excluded.body,
      sort_order = excluded.sort_order,
      visible = excluded.visible,
      updated_by = v_actor,
      updated_at = now()
  returning id into v_id;

  v_action := case when v_id is not null then 'updated' else 'created' end;
  -- determine created vs updated is not trivial after upsert; audit as saved
  v_action := 'saved';

  insert into public.platform_audit_log (actor, action, entity_type, entity_id, detail)
  values (v_actor, v_action, 'page_section', v_page || ':' || v_key,
          jsonb_build_object('title', coalesce(p_title, ''), 'visible', p_visible));

  return jsonb_build_object('page_slug', v_page, 'section_key', v_key, 'action', v_action);
end;
$$;

create or replace function public.sarh_admin_delete_section(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_section record;
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  select page_slug, section_key into v_section
  from public.platform_page_sections where id = p_id;
  if not found then
    raise exception 'القسم غير موجود.' using errcode = '22023';
  end if;
  delete from public.platform_page_sections where id = p_id;
  insert into public.platform_audit_log (actor, action, entity_type, entity_id, detail)
  values (v_actor, 'deleted', 'page_section', v_section.page_slug || ':' || v_section.section_key, '{}'::jsonb);
  return jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Users & roles RPCs
-- ---------------------------------------------------------------------------
create or replace function public.sarh_admin_list_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', u.id,
      'email', u.email,
      'created_at', u.created_at,
      'username', p.username,
      'roles', coalesce((
        select jsonb_agg(r.role_slug) from public.platform_user_roles r where r.user_id = u.id
      ), '[]'::jsonb),
      'is_store_admin', exists(select 1 from public.store_admins sa where sa.user_id = u.id)
    ) order by u.created_at desc)
    from auth.users u
    left join public.profiles p on p.id = u.id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.sarh_admin_assign_role(p_user_id uuid, p_role_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_slug text := lower(btrim(coalesce(p_role_slug, '')));
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if not exists(select 1 from auth.users where id = p_user_id) then
    raise exception 'المستخدم غير موجود.' using errcode = '22023';
  end if;
  if not exists(select 1 from public.platform_roles where slug = v_slug) then
    raise exception 'الدور غير معروف.' using errcode = '22023';
  end if;
  -- only owners can grant owner role
  if v_slug = 'owner' and not exists(select 1 from public.store_admins where user_id = v_actor)
     and not exists(select 1 from public.platform_user_roles where user_id = v_actor and role_slug = 'owner') then
    raise exception 'غير مصرح بمنح دور المالك.' using errcode = '42501';
  end if;
  insert into public.platform_user_roles (user_id, role_slug, granted_by)
  values (p_user_id, v_slug, v_actor)
  on conflict (user_id, role_slug) do nothing;
  insert into public.platform_audit_log (actor, action, entity_type, entity_id, detail)
  values (v_actor, 'role_assigned', 'user', p_user_id::text,
          jsonb_build_object('role', v_slug));
  return jsonb_build_object('user_id', p_user_id, 'role', v_slug, 'assigned', true);
end;
$$;

create or replace function public.sarh_admin_revoke_role(p_user_id uuid, p_role_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_slug text := lower(btrim(coalesce(p_role_slug, '')));
  v_owner_count integer;
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if v_slug = 'owner' then
    select count(*) into v_owner_count
    from public.platform_user_roles where role_slug = 'owner';
    if v_owner_count <= 1 then
      raise exception 'لا يمكن إلغاء آخر دور مالك.' using errcode = '22023';
    end if;
  end if;
  delete from public.platform_user_roles
  where user_id = p_user_id and role_slug = v_slug;
  insert into public.platform_audit_log (actor, action, entity_type, entity_id, detail)
  values (v_actor, 'role_revoked', 'user', p_user_id::text,
          jsonb_build_object('role', v_slug));
  return jsonb_build_object('user_id', p_user_id, 'role', v_slug, 'revoked', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Settings RPCs
-- ---------------------------------------------------------------------------
create or replace function public.sarh_admin_get_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_object_agg(key, value) from public.platform_settings
  ), '{}'::jsonb);
end;
$$;

create or replace function public.sarh_admin_save_setting(p_key text, p_value jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_key text := btrim(coalesce(p_key, ''));
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if v_key !~ '^[a-z][a-z0-9_.-]{1,79}$' then
    raise exception 'مفتاح الإعداد غير صالح.' using errcode = '22023';
  end if;
  insert into public.platform_settings (key, value, updated_by, updated_at)
  values (v_key, coalesce(p_value, '{}'::jsonb), v_actor, now())
  on conflict (key) do update
  set value = excluded.value, updated_by = v_actor, updated_at = now();
  insert into public.platform_audit_log (actor, action, entity_type, entity_id, detail)
  values (v_actor, 'setting_saved', 'setting', v_key, jsonb_build_object('value', coalesce(p_value, '{}'::jsonb)));
  return jsonb_build_object('key', v_key, 'saved', true);
end;
$$;

create or replace function public.sarh_admin_save_settings(p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_key text;
  v_value jsonb;
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'بيانات الإعدادات غير صالحة.' using errcode = '22023';
  end if;
  for v_key, v_value in select key, value from jsonb_each(p_settings) loop
    if v_key !~ '^[a-z][a-z0-9_.-]{1,79}$' then
      raise exception 'مفتاح الإعداد غير صالح.' using errcode = '22023';
    end if;
    insert into public.platform_settings (key, value, updated_by, updated_at)
    values (v_key, v_value, v_actor, now())
    on conflict (key) do update
    set value = excluded.value, updated_by = v_actor, updated_at = now();
  end loop;
  insert into public.platform_audit_log (actor, action, entity_type, entity_id, detail)
  values (v_actor, 'settings_saved', 'settings', 'bulk', jsonb_build_object('keys', (select jsonb_agg(k) from jsonb_object_keys(p_settings) as k)));
  return jsonb_build_object('saved', true, 'count', (select count(*) from jsonb_object_keys(p_settings)));
end;
$$;

-- ---------------------------------------------------------------------------
-- Audit RPC
-- ---------------------------------------------------------------------------
create or replace function public.sarh_admin_list_audit(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 100), 500));
begin
  if v_actor is null or not public.sarh_is_platform_admin() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id,
      'actor', a.actor,
      'action', a.action,
      'entity_type', a.entity_type,
      'entity_id', a.entity_id,
      'detail', a.detail,
      'created_at', a.created_at
    ) order by a.created_at desc, a.id desc)
    from (select * from public.platform_audit_log order by created_at desc, id desc limit v_limit) a
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Public read helpers (site)
-- ---------------------------------------------------------------------------
create or replace function public.get_platform_products()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'slug', p.slug, 'name', p.name, 'description', p.description,
    'price_iqd', p.price_iqd, 'active', p.active, 'featured', p.featured,
    'sort_order', p.sort_order, 'image_url', p.image_url
  ) order by p.sort_order, p.slug), '[]'::jsonb)
  from public.platform_products p where p.active = true;
$$;

create or replace function public.get_platform_page_sections(p_page text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'page_slug', s.page_slug, 'section_key', s.section_key,
    'title', s.title, 'body', s.body, 'sort_order', s.sort_order, 'visible', s.visible
  ) order by s.sort_order, s.section_key), '[]'::jsonb)
  from public.platform_page_sections s
  where s.page_slug = btrim(coalesce(p_page, '')) and s.visible = true;
$$;

grant execute on function public.get_platform_products() to anon, authenticated;
grant execute on function public.get_platform_page_sections(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function public.sarh_admin_list_products() from public, anon;
revoke all on function public.sarh_admin_save_product(text, text, text, integer, boolean, boolean, integer, text) from public, anon;
revoke all on function public.sarh_admin_delete_product(text) from public, anon;
revoke all on function public.sarh_admin_list_sections(text) from public, anon;
revoke all on function public.sarh_admin_save_section(text, text, text, text, integer, boolean) from public, anon;
revoke all on function public.sarh_admin_delete_section(uuid) from public, anon;
revoke all on function public.sarh_admin_list_users() from public, anon;
revoke all on function public.sarh_admin_assign_role(uuid, text) from public, anon;
revoke all on function public.sarh_admin_revoke_role(uuid, text) from public, anon;
revoke all on function public.sarh_admin_get_settings() from public, anon;
revoke all on function public.sarh_admin_save_setting(text, jsonb) from public, anon;
revoke all on function public.sarh_admin_save_settings(jsonb) from public, anon;
revoke all on function public.sarh_admin_list_audit(integer) from public, anon;

grant execute on function public.sarh_admin_list_products() to authenticated;
grant execute on function public.sarh_admin_save_product(text, text, text, integer, boolean, boolean, integer, text) to authenticated;
grant execute on function public.sarh_admin_delete_product(text) to authenticated;
grant execute on function public.sarh_admin_list_sections(text) to authenticated;
grant execute on function public.sarh_admin_save_section(text, text, text, text, integer, boolean) to authenticated;
grant execute on function public.sarh_admin_delete_section(uuid) to authenticated;
grant execute on function public.sarh_admin_list_users() to authenticated;
grant execute on function public.sarh_admin_assign_role(uuid, text) to authenticated;
grant execute on function public.sarh_admin_revoke_role(uuid, text) to authenticated;
grant execute on function public.sarh_admin_get_settings() to authenticated;
grant execute on function public.sarh_admin_save_setting(text, jsonb) to authenticated;
grant execute on function public.sarh_admin_save_settings(jsonb) to authenticated;
grant execute on function public.sarh_admin_list_audit(integer) to authenticated;
