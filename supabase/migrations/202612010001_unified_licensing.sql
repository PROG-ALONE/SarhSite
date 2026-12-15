begin;

create schema if not exists sarh_private;
revoke all on schema sarh_private from public, anon, authenticated;

create table public.sarh_account_links (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_slug text not null references public.store_products(slug),
  product_subject uuid not null,
  linked_at timestamptz not null default now(),
  primary key(user_id, product_slug),
  unique(product_slug, product_subject)
);
create table public.sarh_trials (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_slug text not null references public.store_products(slug),
  started_at timestamptz not null default now(),
  primary key(user_id, product_slug)
);
create table public.sarh_licenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_slug text not null references public.store_products(slug),
  kind text not null check(kind in ('owner', 'gift', 'paid')),
  source_key text not null unique,
  status text not null default 'active' check(status in ('active', 'revoked')),
  issued_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index sarh_licenses_owner_product on public.sarh_licenses(user_id, product_slug);
create table public.sarh_license_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  product_slug text not null references public.store_products(slug),
  action text not null,
  result text not null,
  created_at timestamptz not null default now()
);
create index sarh_license_events_owner_time on public.sarh_license_events(user_id, created_at desc);
create table public.sarh_owner_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  requested_at timestamptz not null default now(),
  approved_by uuid references auth.users(id),
  approved_at timestamptz
);
create table sarh_private.gift_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  product_slug text not null references public.store_products(slug) check(product_slug = 'mihwer'),
  max_uses integer not null check(max_uses between 1 and 1000),
  use_count integer not null default 0 check(use_count >= 0 and use_count <= max_uses),
  disabled boolean not null default false,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create table sarh_private.gift_redemptions (
  code_id uuid not null references sarh_private.gift_codes(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  primary key(code_id, user_id)
);
create table sarh_private.link_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nonce_hash text not null unique check(nonce_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz
);
create index sarh_link_challenges_user_expiry
  on sarh_private.link_challenges(user_id, expires_at desc);

do $$
declare t text;
begin
  foreach t in array array['sarh_account_links','sarh_trials','sarh_licenses','sarh_license_events','sarh_owner_requests'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('alter table public.%I force row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy own_read on public.%I for select to authenticated using (user_id = (select auth.uid()))',t);
  end loop;
end $$;
revoke all on all tables in schema sarh_private from public, anon, authenticated;

create function sarh_private.require_user() returns uuid language plpgsql stable security definer
set search_path = '' as $$
declare principal uuid := auth.uid();
begin
  if principal is null then raise exception 'unauthenticated' using errcode='42501'; end if;
  return principal;
end $$;
create function sarh_private.require_admin() returns uuid language plpgsql stable security definer
set search_path = '' as $$
declare principal uuid := sarh_private.require_user();
begin
  if not exists(select 1 from public.store_admins where user_id=principal) then
    raise exception 'admin_required' using errcode='42501';
  end if;
  return principal;
end $$;
create function sarh_private.access_state(p_user uuid, p_product text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'product_slug',p_product,
    'status', case
      when exists(select 1 from public.sarh_licenses where user_id=p_user and product_slug=p_product and status='active') then 'lifetime'
      when exists(select 1 from public.sarh_licenses where user_id=p_user and product_slug=p_product and status='revoked') then 'revoked'
      when t.started_at is null then 'trial_not_started'
      when t.started_at+interval '72 hours'>statement_timestamp() then 'trial_active'
      else 'trial_expired' end,
    'trial_started_at',t.started_at,
    'trial_expires_at',t.started_at+interval '72 hours',
    'linked',exists(select 1 from public.sarh_account_links where user_id=p_user and product_slug=p_product))
  from (select 1) dummy left join public.sarh_trials t on t.user_id=p_user and t.product_slug=p_product
$$;
create function public.sarh_license_account() returns jsonb language plpgsql security definer set search_path = '' as $$
declare principal uuid := sarh_private.require_user();
begin
  return jsonb_build_object(
    'products',jsonb_build_array(sarh_private.access_state(principal,'mihwer')),
    'licenses',coalesce((select jsonb_agg(to_jsonb(l) - 'source_key') from public.sarh_licenses l where user_id=principal),'[]'),
    'events',coalesce((select jsonb_agg(to_jsonb(e)) from (select action,result,product_slug,created_at from public.sarh_license_events where user_id=principal order by id desc limit 50)e),'[]'),
    'owner_requested',exists(select 1 from public.sarh_owner_requests where user_id=principal),
    'is_admin',exists(select 1 from public.store_admins where user_id=principal));
end $$;
create function public.sarh_request_owner() returns jsonb language plpgsql security definer set search_path = '' as $$
declare principal uuid := sarh_private.require_user();
begin
  insert into public.sarh_owner_requests(user_id) values(principal) on conflict do nothing;
  return jsonb_build_object('status','pending_admin_review');
end $$;
create function public.sarh_create_link_challenge() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare principal uuid := sarh_private.require_user(); raw_nonce text;
begin
  perform pg_advisory_xact_lock(hashtextextended('sarh-link-challenge:'||principal,0));
  delete from sarh_private.link_challenges
    where user_id=principal and (consumed_at is not null or expires_at<=statement_timestamp());
  raw_nonce := encode(extensions.gen_random_bytes(32),'hex');
  update sarh_private.link_challenges set consumed_at=statement_timestamp()
    where user_id=principal and consumed_at is null;
  insert into sarh_private.link_challenges(user_id,nonce_hash,expires_at)
    values(principal,encode(extensions.digest(raw_nonce,'sha256'),'hex'),statement_timestamp()+interval '5 minutes');
  return jsonb_build_object('nonce',raw_nonce,'expires_at',statement_timestamp()+interval '5 minutes');
end $$;
create function public.sarh_admin_owner_requests() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform sarh_private.require_admin();
  return coalesce((select jsonb_agg(to_jsonb(r)) from public.sarh_owner_requests r),'[]');
end $$;
create function public.sarh_admin_approve_owner(p_user uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform sarh_private.require_admin();
  raise exception 'owner_verification_not_configured' using errcode='55000';
end $$;
create function public.sarh_admin_issue_gift(p_max_uses integer default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := sarh_private.require_admin(); raw_code text; code_id uuid;
begin
  if p_max_uses is null or p_max_uses not between 1 and 1000 then raise exception 'invalid_use_limit' using errcode='22023'; end if;
  raw_code := upper(encode(extensions.gen_random_bytes(24),'hex'));
  insert into sarh_private.gift_codes(code_hash,product_slug,max_uses,created_by)
  values(encode(extensions.digest(raw_code,'sha256'),'hex'),'mihwer',p_max_uses,actor) returning id into code_id;
  insert into public.sarh_license_events(user_id,product_slug,action,result) values(actor,'mihwer','gift_created','issued_once');
  return jsonb_build_object('id',code_id,'code',raw_code,'max_uses',p_max_uses,'product_slug','mihwer');
end $$;
create function public.sarh_admin_gifts() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform sarh_private.require_admin();
  return coalesce((select jsonb_agg(to_jsonb(c)-'code_hash') from sarh_private.gift_codes c),'[]');
end $$;
create function public.sarh_admin_update_gift(p_id uuid,p_max_uses integer,p_disabled boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := sarh_private.require_admin();
begin
  if p_max_uses is null or p_max_uses not between 1 and 1000 or p_disabled is null then raise exception 'invalid_gift_policy' using errcode='22023'; end if;
  update sarh_private.gift_codes set max_uses=p_max_uses,disabled=p_disabled where id=p_id and use_count<=p_max_uses;
  if not found then raise exception 'invalid_gift_policy' using errcode='22023'; end if;
  insert into public.sarh_license_events(user_id,product_slug,action,result) values(actor,'mihwer','gift_policy_updated','updated');
  return jsonb_build_object('status','updated');
end $$;

create function public.sarh_redeem_license(p_code text,p_product text default 'mihwer') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare principal uuid := sarh_private.require_user(); normalized text; gift sarh_private.gift_codes%rowtype; paid jsonb; attempt_id bigint;
begin
  if p_product is distinct from 'mihwer' then raise exception 'unsupported_product' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sarh-redeem:'||principal,0));
  if (select count(*) from public.sarh_license_events where user_id=principal and action='redeem' and created_at>now()-interval '15 minutes')>=5 then
    insert into public.sarh_license_events(user_id,product_slug,action,result) values(principal,p_product,'redeem_throttled','rejected');
    return jsonb_build_object('valid',false,'message','محاولات كثيرة؛ انتظر 15 دقيقة.');
  end if;
  insert into public.sarh_license_events(user_id,product_slug,action,result) values(principal,p_product,'redeem','rejected') returning id into attempt_id;
  if p_code is null or length(p_code)>256 then return jsonb_build_object('valid',false,'message','تعذر استرداد الرمز.'); end if;
  normalized := regexp_replace(upper(btrim(p_code)),'[\s-]','','g');
  select * into gift from sarh_private.gift_codes where code_hash=encode(extensions.digest(normalized,'sha256'),'hex') for update;
  if found then
    if gift.disabled or gift.product_slug<>p_product or gift.use_count>=gift.max_uses or exists(
      select 1 from sarh_private.gift_redemptions where code_id=gift.id and user_id=principal) then
      return jsonb_build_object('valid',false,'message','تعذر استرداد الرمز.');
    end if;
    insert into sarh_private.gift_redemptions(code_id,user_id) values(gift.id,principal);
    update sarh_private.gift_codes set use_count=use_count+1 where id=gift.id;
    insert into public.sarh_licenses(user_id,product_slug,kind,source_key)
    values(principal,p_product,'gift','gift:'||gift.id||':'||principal);
    update public.sarh_license_events set result='granted' where id=attempt_id;
    insert into public.sarh_license_events(user_id,product_slug,action,result) values(principal,p_product,'gift_redeemed','granted');
    return jsonb_build_object('valid',true,'access',sarh_private.access_state(principal,p_product));
  end if;
  paid := public.redeem_store_activation_code(p_code,p_product);
  if paid->>'valid'='true' then
    update public.sarh_license_events set result='granted' where id=attempt_id;
    insert into public.sarh_license_events(user_id,product_slug,action,result) values(principal,p_product,'paid_redeemed','granted');
    return jsonb_build_object('valid',true,'access',sarh_private.access_state(principal,p_product));
  end if;
  return jsonb_build_object('valid',false,'message','تعذر استرداد الرمز.');
end $$;

create function sarh_private.sync_paid_license() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.product_slug<>'mihwer' then return new; end if;
  if new.status='activated' and exists(select 1 from public.store_orders where id=new.order_id and user_id=new.user_id and status in ('paid','partially_refunded')) then
    insert into public.sarh_licenses(user_id,product_slug,kind,source_key)
    values(new.user_id,new.product_slug,'paid','paid:'||new.id) on conflict(source_key) do nothing;
  elsif new.status='revoked' then
    update public.sarh_licenses set status='revoked',revoked_at=coalesce(revoked_at,now()) where source_key='paid:'||new.id and status<>'revoked';
    if found then
      insert into public.sarh_license_events(user_id,product_slug,action,result) values(new.user_id,new.product_slug,'refund_revocation','revoked');
    end if;
  end if;
  return new;
end $$;
create trigger sarh_paid_license_sync after insert or update of status on public.store_entitlements
for each row execute function sarh_private.sync_paid_license();

-- Only the trusted linking service may supply the product subject after checking both live sessions.
create function public.sarh_link_verified_account(p_user uuid,p_subject uuid,p_nonce text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare challenge_id uuid;
begin
  if p_user is null or p_subject is null or p_nonce is null or p_nonce !~ '^[0-9a-fA-F]{64}$' then
    raise exception 'identity_or_challenge_required' using errcode='22023';
  end if;
  select id into challenge_id from sarh_private.link_challenges
    where user_id=p_user and nonce_hash=encode(extensions.digest(lower(p_nonce),'sha256'),'hex')
      and consumed_at is null and expires_at>statement_timestamp()
    for update;
  if not found then raise exception 'link_challenge_invalid_or_expired' using errcode='42501'; end if;
  update sarh_private.link_challenges set consumed_at=statement_timestamp() where id=challenge_id;
  perform pg_advisory_xact_lock(hashtextextended('sarh-link:'||p_user,0));
  if exists(select 1 from public.sarh_account_links where user_id=p_user and product_slug='mihwer' and product_subject=p_subject) then
    return jsonb_build_object('status','linked');
  end if;
  insert into public.sarh_account_links(user_id,product_slug,product_subject) values(p_user,'mihwer',p_subject);
  insert into public.sarh_license_events(user_id,product_slug,action,result) values(p_user,'mihwer','account_linked','linked');
  return jsonb_build_object('status','linked');
end $$;
create function public.sarh_product_access(p_subject uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare principal uuid; access jsonb;
begin
  select user_id into principal from public.sarh_account_links where product_slug='mihwer' and product_subject=p_subject;
  if not found then return jsonb_build_object('status','link_required'); end if;
  insert into public.sarh_trials(user_id,product_slug) values(principal,'mihwer') on conflict do nothing;
  access := sarh_private.access_state(principal,'mihwer');
  return access||jsonb_build_object('product_subject',p_subject,'sarh_user_id',principal,'verified_at',statement_timestamp());
end $$;

revoke all on all functions in schema sarh_private from public, anon, authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname like 'sarh_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated',f.signature);
    if f.signature::text like 'sarh_link_verified_account(%' or f.signature::text like 'sarh_product_access(%' then
      execute format('grant execute on function %s to service_role',f.signature);
    else
      execute format('grant execute on function %s to authenticated',f.signature);
    end if;
  end loop;
end $$;
commit;
