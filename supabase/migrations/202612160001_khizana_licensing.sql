-- SARH — Khizana support in the unified licensing center.
-- Adds product-aware account linking, unlink, and license redemption for khizana.
-- No data is changed by this file. It only replaces/creates functions + relaxes one check.
-- Apply only with owner approval (this file has not been applied to Production).

begin;

-- 1) Gift codes may target khizana as well as mihwer.
alter table sarh_private.gift_codes drop constraint if exists gift_codes_product_slug_check;
alter table sarh_private.gift_codes
  add constraint gift_codes_product_slug_check check (product_slug in ('mihwer','khizana'));

-- 2) Redemption accepts mihwer and khizana.
create or replace function public.sarh_redeem_license(p_code text, p_product text default 'mihwer')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  principal uuid := sarh_private.require_user();
  normalized text;
  gift sarh_private.gift_codes%rowtype;
  paid jsonb;
  attempt_id bigint;
begin
  if p_product is null or p_product not in ('mihwer','khizana') then
    raise exception 'unsupported_product' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sarh-redeem:' || principal, 0));
  if (select count(*) from public.sarh_license_events where user_id = principal and action = 'redeem'
    and created_at > now() - interval '15 minutes') >= 5 then
    insert into public.sarh_license_events(user_id, product_slug, action, result)
    values(principal, p_product, 'redeem_throttled', 'rejected');
    return jsonb_build_object('valid', false, 'message', 'محاولات كثيرة؛ انتظر 15 دقيقة.');
  end if;
  insert into public.sarh_license_events(user_id, product_slug, action, result)
  values(principal, p_product, 'redeem', 'rejected') returning id into attempt_id;
  if p_code is null or length(p_code) > 256 then
    return jsonb_build_object('valid', false, 'message', 'تعذر استرداد الرمز.');
  end if;
  normalized := regexp_replace(upper(btrim(p_code)), '[\s-]', '', 'g');
  select * into gift from sarh_private.gift_codes
    where code_hash = encode(extensions.digest(normalized, 'sha256'), 'hex') for update;
  if found then
    if gift.disabled or gift.product_slug <> p_product or gift.use_count >= gift.max_uses
      or (gift.expires_at is not null and gift.expires_at <= clock_timestamp())
      or exists(select 1 from sarh_private.gift_redemptions where code_id = gift.id and user_id = principal) then
      return jsonb_build_object('valid', false, 'message', 'تعذر استرداد الرمز.');
    end if;
    insert into sarh_private.gift_redemptions(code_id, user_id) values(gift.id, principal);
    update sarh_private.gift_codes set use_count = use_count + 1 where id = gift.id;
    insert into public.sarh_licenses(user_id, product_slug, kind, source_key)
    values(principal, p_product, 'gift', 'gift:' || gift.id || ':' || principal);
    update public.sarh_license_events set result = 'granted' where id = attempt_id;
    insert into public.sarh_license_events(user_id, product_slug, action, result)
    values(principal, p_product, 'gift_redeemed', 'granted');
    return jsonb_build_object('valid', true, 'access', sarh_private.access_state(principal, p_product));
  end if;
  paid := public.redeem_store_activation_code(p_code, p_product);
  if paid->>'valid' = 'true' then
    update public.sarh_license_events set result = 'granted' where id = attempt_id;
    insert into public.sarh_license_events(user_id, product_slug, action, result)
    values(principal, p_product, 'paid_redeemed', 'granted');
    return jsonb_build_object('valid', true, 'access', sarh_private.access_state(principal, p_product));
  end if;
  return jsonb_build_object('valid', false, 'message', 'تعذر استرداد الرمز.');
end $$;

-- 3) Product-aware linking (subject is verified by the edge function for the same product).
create or replace function public.sarh_link_verified_account(
  p_user uuid, p_subject uuid, p_nonce text, p_product text default 'mihwer'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare challenge_id uuid;
begin
  if p_product is null or p_product not in ('mihwer','khizana') then
    raise exception 'unsupported_product' using errcode = '22023';
  end if;
  if p_user is null or p_subject is null or p_nonce is null or p_nonce !~ '^[0-9a-fA-F]{64}$' then
    raise exception 'identity_or_challenge_required' using errcode = '22023';
  end if;
  select id into challenge_id from sarh_private.link_challenges
    where user_id = p_user and nonce_hash = encode(extensions.digest(lower(p_nonce), 'sha256'), 'hex')
      and consumed_at is null and expires_at > statement_timestamp()
    for update;
  if not found then raise exception 'link_challenge_invalid_or_expired' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('sarh-link:' || p_user || ':' || p_product, 0));
  -- The nonce is single-use, even when the same pair is already linked.
  update sarh_private.link_challenges set consumed_at = statement_timestamp() where id = challenge_id;
  if exists(select 1 from public.sarh_account_links
      where user_id = p_user and product_slug = p_product and product_subject = p_subject) then
    return jsonb_build_object('status', 'linked', 'already_linked', true);
  end if;
  insert into public.sarh_account_links(user_id, product_slug, product_subject)
  values(p_user, p_product, p_subject);
  insert into public.sarh_license_events(user_id, product_slug, action, result)
  values(p_user, p_product, 'account_linked', 'linked');
  return jsonb_build_object('status', 'linked');
end $$;

-- 4) Product access for a product subject (khizana included).
create or replace function public.sarh_product_access(p_subject uuid, p_product text default 'mihwer')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare principal uuid; access jsonb;
begin
  if p_product is null or p_product not in ('mihwer','khizana') then
    raise exception 'unsupported_product' using errcode = '22023';
  end if;
  select user_id into principal from public.sarh_account_links
    where product_slug = p_product and product_subject = p_subject;
  if not found then return jsonb_build_object('status','link_required','linked',false); end if;
  insert into public.sarh_trials(user_id, product_slug) values(principal, p_product) on conflict do nothing;
  access := sarh_private.access_state(principal, p_product);
  return access || jsonb_build_object(
    'product_subject', p_subject,
    'sarh_user_id', principal,
    'verified_at', statement_timestamp()
  );
end $$;

-- 5) Unlink (both identities verified by the edge function before this call).
create or replace function public.sarh_unlink_verified_account(
  p_user uuid, p_subject uuid, p_product text default 'khizana'
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_product is null or p_product not in ('mihwer','khizana') then
    raise exception 'unsupported_product' using errcode = '22023';
  end if;
  if p_user is null or p_subject is null then
    raise exception 'identity_required' using errcode = '22023';
  end if;
  delete from public.sarh_account_links
    where user_id = p_user and product_subject = p_subject and product_slug = p_product;
  if found then
    insert into public.sarh_license_events(user_id, product_slug, action, result)
    values(p_user, p_product, 'account_unlinked', 'unlinked');
  end if;
  return jsonb_build_object('status', 'unlinked');
end $$;

-- 6) Paid store entitlement sync applies to khizana too (no longer mihwer-only).
create or replace function sarh_private.sync_paid_license() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'activated' and exists(
    select 1 from public.store_orders where id = new.order_id and user_id = new.user_id
      and status in ('paid','partially_refunded')
  ) then
    insert into public.sarh_licenses(user_id, product_slug, kind, source_key)
    values(new.user_id, new.product_slug, 'paid', 'paid:' || new.id) on conflict(source_key) do nothing;
  elsif new.status = 'revoked' then
    update public.sarh_licenses set status = 'revoked', revoked_at = coalesce(revoked_at, now())
      where source_key = 'paid:' || new.id and status <> 'revoked';
    if found then
      insert into public.sarh_license_events(user_id, product_slug, action, result)
      values(new.user_id, new.product_slug, 'refund_revocation', 'revoked');
    end if;
  end if;
  return new;
end $$;

-- 7) License account summary includes both products.
create or replace function public.sarh_license_account() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare principal uuid := sarh_private.require_user();
begin
  return jsonb_build_object(
    'products', jsonb_build_array(
      sarh_private.access_state(principal,'mihwer'),
      sarh_private.access_state(principal,'khizana')
    ),
    'licenses', coalesce((select jsonb_agg(to_jsonb(l) - 'source_key') from public.sarh_licenses l where user_id = principal),'[]'),
    'events', coalesce((select jsonb_agg(to_jsonb(e)) from (
      select action, result, product_slug, created_at from public.sarh_license_events
      where user_id = principal order by id desc limit 50
    ) e),'[]'),
    'owner_requested', exists(select 1 from public.sarh_owner_requests where user_id = principal),
    'is_admin', exists(select 1 from public.store_admins where user_id = principal));
end $$;

-- 8) Grants: only the trusted service role may link/unlink/check product access.
revoke all on function public.sarh_redeem_license(text, text) from public, anon;
grant execute on function public.sarh_redeem_license(text, text) to authenticated;
revoke all on function public.sarh_link_verified_account(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.sarh_link_verified_account(uuid, uuid, text, text) to service_role;
revoke all on function public.sarh_product_access(uuid, text) from public, anon, authenticated;
grant execute on function public.sarh_product_access(uuid, text) to service_role;
revoke all on function public.sarh_unlink_verified_account(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.sarh_unlink_verified_account(uuid, uuid, text) to service_role;

commit;
