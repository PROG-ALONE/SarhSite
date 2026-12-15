begin;

create or replace function sarh_private.access_state(p_user uuid, p_product text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'product_slug',p_product,
    'status', case
      when exists(select 1 from public.sarh_licenses where user_id=p_user and product_slug=p_product and status='active') then 'lifetime'
      when exists(select 1 from public.sarh_licenses where user_id=p_user and product_slug=p_product and status='revoked') then 'revoked'
      when t.started_at is null then 'trial_not_started'
      when t.started_at+interval '48 hours'>statement_timestamp() then 'trial_active'
      else 'trial_expired' end,
    'trial_started_at',t.started_at,
    'trial_expires_at',t.started_at+interval '48 hours',
    'server_now',statement_timestamp(),
    'linked',exists(select 1 from public.sarh_account_links where user_id=p_user and product_slug=p_product))
  from (select 1) dummy left join public.sarh_trials t on t.user_id=p_user and t.product_slug=p_product
$$;

comment on table public.sarh_trials is
  'Trial start is recorded once by the server. Current access expires 48 hours after that original timestamp.';

commit;
