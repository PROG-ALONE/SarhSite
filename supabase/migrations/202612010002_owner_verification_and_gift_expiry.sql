begin;

alter table sarh_private.gift_codes add column expires_at timestamptz;

create function sarh_private.issue_gift(p_max_uses integer, p_expires_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := sarh_private.require_admin();
  raw_code text;
  code_id uuid;
begin
  if p_max_uses is null or p_max_uses not between 1 and 1000 then
    raise exception 'invalid_use_limit' using errcode = '22023';
  end if;
  if p_expires_at is not null and p_expires_at <= clock_timestamp() then
    raise exception 'invalid_gift_expiry' using errcode = '22023';
  end if;
  raw_code := upper(encode(extensions.gen_random_bytes(24), 'hex'));
  insert into sarh_private.gift_codes(code_hash, product_slug, max_uses, created_by, expires_at)
  values(encode(extensions.digest(raw_code, 'sha256'), 'hex'), 'mihwer', p_max_uses, actor, p_expires_at)
  returning id into code_id;
  insert into public.sarh_license_events(user_id, product_slug, action, result)
  values(actor, 'mihwer', 'gift_created', 'issued_once');
  return jsonb_build_object('id', code_id, 'code', raw_code, 'max_uses', p_max_uses,
    'product_slug', 'mihwer', 'expires_at', p_expires_at);
end $$;
revoke all on function sarh_private.issue_gift(integer, timestamptz) from public, anon, authenticated;

create or replace function public.sarh_admin_issue_gift(p_max_uses integer default 1)
returns jsonb language sql security definer set search_path = '' as $$
  select sarh_private.issue_gift(p_max_uses, null)
$$;

create function public.sarh_admin_issue_gift_with_expiry(p_max_uses integer, p_expires_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_expires_at is null then raise exception 'invalid_gift_expiry' using errcode = '22023'; end if;
  return sarh_private.issue_gift(p_max_uses, p_expires_at);
end $$;

create function public.sarh_admin_set_gift_expiry(p_id uuid, p_expires_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := sarh_private.require_admin();
begin
  if p_expires_at is not null and p_expires_at <= clock_timestamp() then
    raise exception 'invalid_gift_expiry' using errcode = '22023';
  end if;
  update sarh_private.gift_codes set expires_at = p_expires_at where id = p_id;
  if not found then raise exception 'invalid_gift_policy' using errcode = '22023'; end if;
  insert into public.sarh_license_events(user_id, product_slug, action, result)
  values(actor, 'mihwer', 'gift_policy_updated', 'updated');
  return jsonb_build_object('status', 'updated', 'expires_at', p_expires_at);
end $$;

create or replace function public.sarh_redeem_license(p_code text, p_product text default 'mihwer')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  principal uuid := sarh_private.require_user();
  normalized text;
  gift sarh_private.gift_codes%rowtype;
  paid jsonb;
  attempt_id bigint;
begin
  if p_product is distinct from 'mihwer' then raise exception 'unsupported_product' using errcode = '22023'; end if;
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

create or replace function public.sarh_admin_approve_owner(p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform sarh_private.require_admin();
  raise exception 'owner_verification_not_configured' using errcode = '55000';
end $$;

revoke all on function public.sarh_admin_issue_gift_with_expiry(integer, timestamptz) from public, anon, authenticated;
revoke all on function public.sarh_admin_set_gift_expiry(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.sarh_admin_issue_gift_with_expiry(integer, timestamptz) to authenticated;
grant execute on function public.sarh_admin_set_gift_expiry(uuid, timestamptz) to authenticated;

commit;
