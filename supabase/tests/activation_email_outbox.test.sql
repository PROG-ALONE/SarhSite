begin;
select plan(32);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
 ('00000000-0000-4000-8000-000000000801','authenticated','authenticated','mail-owner@example.test','',now(),'{}','{}',now(),now()),
 ('00000000-0000-4000-8000-000000000802','authenticated','authenticated','mail-other@example.test','',now(),'{}','{}',now(),now()),
 ('00000000-0000-4000-8000-000000000803','authenticated','authenticated','mail-admin@example.test','',now(),'{}','{}',now(),now());
insert into public.store_admins(user_id) values ('00000000-0000-4000-8000-000000000803');
insert into public.store_orders(id,user_id,idempotency_key,status,subtotal_iqd,total_iqd,wayl_reference_id,paid_at)
values
 ('00000000-0000-4000-8000-000000000811','00000000-0000-4000-8000-000000000801',
  '00000000-0000-4000-8000-000000000821','paid',45000,45000,'LOCAL-OUTBOX-PAID',now()),
 ('00000000-0000-4000-8000-000000000812','00000000-0000-4000-8000-000000000801',
  '00000000-0000-4000-8000-000000000822','pending',45000,45000,'LOCAL-OUTBOX-PENDING',null),
 ('00000000-0000-4000-8000-000000000813','00000000-0000-4000-8000-000000000801',
  '00000000-0000-4000-8000-000000000823','paid',45000,45000,'LOCAL-OUTBOX-LEGACY',now());
insert into public.store_entitlements(id,user_id,order_id,product_slug,activation_code_hash,
  activation_code_ciphertext,activation_code_iv,activation_code_preview)
values
 ('00000000-0000-4000-8000-000000000831','00000000-0000-4000-8000-000000000801',
  '00000000-0000-4000-8000-000000000811','khizana',repeat('d',64),'cipher','iv','TEST'),
 ('00000000-0000-4000-8000-000000000832','00000000-0000-4000-8000-000000000801',
  '00000000-0000-4000-8000-000000000812','khizana',repeat('e',64),'cipher','iv','TEST');

alter table public.store_entitlements disable trigger store_entitlement_email_outbox;
insert into public.store_entitlements(id,user_id,order_id,product_slug,activation_code_hash,
  activation_code_ciphertext,activation_code_iv,activation_code_preview)
values ('00000000-0000-4000-8000-000000000833','00000000-0000-4000-8000-000000000801',
  '00000000-0000-4000-8000-000000000813','khizana',repeat('f',64),'cipher','iv','TEST');
alter table public.store_entitlements enable trigger store_entitlement_email_outbox;

select is((select status from public.store_activation_email_outbox where entitlement_id =
  '00000000-0000-4000-8000-000000000831'), 'pending', 'insert creates durable pending job');
select ok(not has_table_privilege('authenticated','public.store_activation_email_outbox','select'),
  'ordinary users cannot directly inspect outbox');
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000802',true);
select throws_ok($$select public.request_store_activation_email('00000000-0000-4000-8000-000000000831')$$,
  '42501',null,'another user cannot resend');
select throws_ok($$select public.get_store_activation_email_statuses()$$,
  '42501',null,'non-admin cannot inspect admin delivery status');
select throws_ok($$select public.claim_store_activation_email(null)$$,
  '42501',null,'non-service role cannot claim email jobs');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000801',true);
select throws_ok($$select public.request_store_activation_email('00000000-0000-4000-8000-000000000832')$$,
  '42501',null,'unpaid entitlement cannot be resent');
select lives_ok($$select public.request_store_activation_email('00000000-0000-4000-8000-000000000831')$$,
  'owner may request resend');
select throws_ok($$select public.request_store_activation_email('00000000-0000-4000-8000-000000000831')$$,
  'P0001',null,'repeated requests are rate limited');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000803',true);
select lives_ok($$select * from public.get_store_activation_email_statuses()$$,'admin can inspect delivery status');
select is((select delivery_status from public.get_store_activation_email_statuses()
  where entitlement_id='00000000-0000-4000-8000-000000000833'),
  'not_queued','legacy entitlement is not falsely marked pending');
select set_config('request.jwt.claim.role','service_role',true);
create temporary table mail_claim as
select * from public.claim_store_activation_email('00000000-0000-4000-8000-000000000831');
select is((select count(*) from mail_claim),1::bigint,'service claims pending job');
select is((select count(*) from public.claim_store_activation_email('00000000-0000-4000-8000-000000000831')),
  0::bigint,'active lease prevents a second claim');
select ok(public.finish_store_activation_email(
  '00000000-0000-4000-8000-000000000831',(select lease_id from mail_claim),false,'delivery_failed'),
  'failed attempt is recorded');
select is((select status from public.store_entitlements where id='00000000-0000-4000-8000-000000000831'),
  'issued','mail failure preserves license');
select is((select status from public.store_activation_email_outbox where entitlement_id='00000000-0000-4000-8000-000000000831'),
  'failed','failed job remains durable');
update public.store_activation_email_outbox set next_attempt_at=now()
where entitlement_id='00000000-0000-4000-8000-000000000831';
create temporary table mail_retry as
select * from public.claim_store_activation_email('00000000-0000-4000-8000-000000000831');
select ok(public.finish_store_activation_email(
  '00000000-0000-4000-8000-000000000831',(select lease_id from mail_retry),true,null),
  'retry can record successful delivery');
select is((select attempts from public.store_activation_email_outbox where entitlement_id='00000000-0000-4000-8000-000000000831'),
  2,'both attempts are counted');
select is((select count(*) from public.claim_store_activation_email('00000000-0000-4000-8000-000000000831')),
  0::bigint,'sent job is not sent again by worker');
select is((select count(*) from public.store_entitlements where order_id='00000000-0000-4000-8000-000000000811'),
  1::bigint,'retry does not issue another license');

update public.store_activation_email_outbox set status='pending', cycle_attempts=0, next_attempt_at=now()
where entitlement_id='00000000-0000-4000-8000-000000000831';
create temporary table retry_cycle as
select * from public.claim_store_activation_email('00000000-0000-4000-8000-000000000831');
select ok(public.finish_store_activation_email(
  '00000000-0000-4000-8000-000000000831',(select lease_id from retry_cycle),false,'delivery_failed'),
  'first cycle failure is recorded');
select is((select extract(epoch from (next_attempt_at-last_attempt_at))::integer
  from public.store_activation_email_outbox where entitlement_id='00000000-0000-4000-8000-000000000831'),
  300,'first retry delay is five minutes');
update public.store_activation_email_outbox set next_attempt_at=now()
where entitlement_id='00000000-0000-4000-8000-000000000831';
truncate retry_cycle;
insert into retry_cycle select * from public.claim_store_activation_email('00000000-0000-4000-8000-000000000831');
select ok(public.finish_store_activation_email(
  '00000000-0000-4000-8000-000000000831',(select lease_id from retry_cycle),false,'delivery_failed'),
  'second cycle failure is recorded');
select is((select extract(epoch from (next_attempt_at-last_attempt_at))::integer
  from public.store_activation_email_outbox where entitlement_id='00000000-0000-4000-8000-000000000831'),
  600,'second retry delay doubles');
update public.store_activation_email_outbox set status='pending', cycle_attempts=4, next_attempt_at=now()
where entitlement_id='00000000-0000-4000-8000-000000000831';
truncate retry_cycle;
insert into retry_cycle select * from public.claim_store_activation_email('00000000-0000-4000-8000-000000000831');
select ok(public.finish_store_activation_email(
  '00000000-0000-4000-8000-000000000831',(select lease_id from retry_cycle),false,'delivery_failed'),
  'fifth failure is recorded');
select is((select status from public.store_activation_email_outbox
  where entitlement_id='00000000-0000-4000-8000-000000000831'),'failed_final','fifth failure is final');
select is((select count(*) from public.claim_store_activation_email('00000000-0000-4000-8000-000000000831')),
  0::bigint,'final failures cannot be claimed automatically');
update public.store_activation_email_outbox set status='pending', cycle_attempts=1,
  lease_id=gen_random_uuid(), lease_expires_at=now()-interval '1 second', next_attempt_at=now()
where entitlement_id='00000000-0000-4000-8000-000000000831';
truncate retry_cycle;
insert into retry_cycle select * from public.claim_store_activation_email('00000000-0000-4000-8000-000000000831');
select is((select count(*) from retry_cycle),1::bigint,'expired lease can be reclaimed');
select is((select cycle_attempts from public.store_activation_email_outbox
  where entitlement_id='00000000-0000-4000-8000-000000000831'),2,'reclaim increments cycle attempts');
update public.store_activation_email_outbox set cycle_attempts=5,lease_expires_at=now()-interval '1 second'
where entitlement_id='00000000-0000-4000-8000-000000000831';
select is((select count(*) from public.claim_store_activation_email('00000000-0000-4000-8000-000000000831')),
  0::bigint,'expired fifth lease is not claimed again');
select is((select status from public.store_activation_email_outbox
  where entitlement_id='00000000-0000-4000-8000-000000000831'),'failed_final','expired fifth lease is final');
select ok(not public.finish_store_activation_email(
  '00000000-0000-4000-8000-000000000831',(select lease_id from retry_cycle),true,null),
  'stale worker cannot mark reclaimed or expired job sent');
update public.store_activation_email_outbox set last_requested_at=now()-interval '2 minutes',
  last_attempt_at=now()-interval '2 minutes'
where entitlement_id='00000000-0000-4000-8000-000000000831';
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000801',true);
select lives_ok($$select public.request_store_activation_email('00000000-0000-4000-8000-000000000831')$$,
  'owner may explicitly restart a final failure');

select * from finish();
rollback;
