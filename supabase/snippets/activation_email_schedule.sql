-- Configure the three named Vault secrets separately before running this script.
-- Do not put secret values in this file or schedule command.
begin;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create or replace function public.schedule_activation_email_worker()
returns void
language plpgsql
security definer
set search_path = pg_catalog, vault, net, pg_temp
as $$
declare
  v_url text;
  v_anon text;
  v_secret text;
begin
  if has_table_privilege('anon', 'net.http_request_queue', 'select')
     or has_table_privilege('authenticated', 'net.http_request_queue', 'select')
     or has_table_privilege('anon', 'net.http_request_queue', 'insert')
     or has_table_privilege('authenticated', 'net.http_request_queue', 'insert')
     or has_table_privilege('anon', 'net.http_request_queue', 'update')
     or has_table_privilege('authenticated', 'net.http_request_queue', 'update')
     or has_table_privilege('anon', 'net.http_request_queue', 'delete')
     or has_table_privilege('authenticated', 'net.http_request_queue', 'delete')
     or has_table_privilege('anon', 'net.http_request_queue', 'truncate')
     or has_table_privilege('authenticated', 'net.http_request_queue', 'truncate') then
    raise exception 'pg_net request queue is accessible to browser roles; refusing to send secrets.';
  end if;
  select decrypted_secret into strict v_url
  from vault.decrypted_secrets where name = 'sarh_email_worker_url';
  select decrypted_secret into strict v_anon
  from vault.decrypted_secrets where name = 'sarh_email_worker_anon_key';
  select decrypted_secret into strict v_secret
  from vault.decrypted_secrets where name = 'sarh_email_worker_secret';
  if length(v_secret) < 32 or
     (v_url <> 'http://kong:8000/functions/v1/store-activation-email'
      and v_url !~ '^https://[a-z0-9-]+\.supabase\.co/functions/v1/store-activation-email$') then
    raise exception 'Activation email worker schedule is not configured.';
  end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_anon, 'apikey', v_anon,
      'x-sarh-worker-secret', v_secret),
    body := '{"action":"process"}'::jsonb,
    timeout_milliseconds := 120000
  );
end;
$$;

revoke all on function public.schedule_activation_email_worker() from public, anon, authenticated;

do $$
begin
  if has_table_privilege('anon', 'net.http_request_queue', 'select')
     or has_table_privilege('authenticated', 'net.http_request_queue', 'select')
     or has_table_privilege('anon', 'net.http_request_queue', 'insert')
     or has_table_privilege('authenticated', 'net.http_request_queue', 'insert')
     or has_table_privilege('anon', 'net.http_request_queue', 'update')
     or has_table_privilege('authenticated', 'net.http_request_queue', 'update')
     or has_table_privilege('anon', 'net.http_request_queue', 'delete')
     or has_table_privilege('authenticated', 'net.http_request_queue', 'delete')
     or has_table_privilege('anon', 'net.http_request_queue', 'truncate')
     or has_table_privilege('authenticated', 'net.http_request_queue', 'truncate') then
    raise exception 'pg_net request queue is accessible to browser roles; do not schedule secrets.';
  end if;
  if (select count(*) from vault.decrypted_secrets where name in
      ('sarh_email_worker_url', 'sarh_email_worker_anon_key', 'sarh_email_worker_secret')) <> 3 then
    raise exception 'Exactly one of each worker Vault secret is required.';
  end if;
  if exists (select 1 from cron.job where jobname = 'sarh-activation-email-worker') then
    raise exception 'Worker schedule already exists; preserve existing job.';
  end if;
  perform cron.schedule('sarh-activation-email-worker', '* * * * *',
    'select public.schedule_activation_email_worker()');
end;
$$;
commit;
