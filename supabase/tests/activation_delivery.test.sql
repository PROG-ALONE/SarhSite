begin;

select plan(23);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  ('00000000-0000-4000-8000-000000000701', 'authenticated', 'authenticated',
   'activation-owner@example.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('00000000-0000-4000-8000-000000000702', 'authenticated', 'authenticated',
   'activation-other@example.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

insert into public.store_orders (
  id, user_id, idempotency_key, status, subtotal_iqd, total_iqd, wayl_reference_id
) values
  ('00000000-0000-4000-8000-000000000711', '00000000-0000-4000-8000-000000000701',
   '00000000-0000-4000-8000-000000000721', 'pending', 45000, 45000, 'LOCAL-ACTIVATION-PAID'),
  ('00000000-0000-4000-8000-000000000712', '00000000-0000-4000-8000-000000000701',
   '00000000-0000-4000-8000-000000000722', 'pending', 45000, 45000, 'LOCAL-ACTIVATION-PENDING'),
  ('00000000-0000-4000-8000-000000000713', '00000000-0000-4000-8000-000000000701',
   '00000000-0000-4000-8000-000000000723', 'pending', 45000, 45000, 'LOCAL-ACTIVATION-REJECTED');

insert into public.store_order_items (order_id, product_slug, label, unit_price_iqd)
select id, 'khizana', 'منتج اختبار', 45000 from public.store_orders
where wayl_reference_id like 'LOCAL-ACTIVATION-%';

select set_config('request.jwt.claim.role', 'service_role', true);

create function pg_temp.activation_payload() returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'product_slug', 'khizana',
    'activation_code_hash', encode(extensions.digest('SARHTESTLOCAL77778888', 'sha256'), 'hex'),
    'activation_code_ciphertext', 'test-ciphertext',
    'activation_code_iv', 'test-iv',
    'activation_code_preview', '8888'
  ));
$$;

select lives_ok(
  $$select public.complete_store_order('LOCAL-ACTIVATION-PAID', null, null, 'Complete',
     45000, 'IQD', now(), pg_temp.activation_payload())$$,
  'confirmed matching payment issues an entitlement'
);
select is((select count(*) from public.store_entitlements where order_id =
  '00000000-0000-4000-8000-000000000711'), 1::bigint, 'one entitlement was issued');
select is((public.complete_store_order('LOCAL-ACTIVATION-PAID', null, null, 'Complete',
  45000, 'IQD', now(), pg_temp.activation_payload())->>'duplicate')::boolean,
  true, 'repeated payment confirmation is detected');
select is((select count(*) from public.store_entitlements where order_id =
  '00000000-0000-4000-8000-000000000711'), 1::bigint, 'duplicate confirmation issues no extra entitlement');

select throws_ok(
  $$select public.complete_store_order('LOCAL-ACTIVATION-PENDING', null, null, 'Pending',
     45000, 'IQD', now(), pg_temp.activation_payload())$$,
  '22023', null, 'pending payment cannot be completed'
);
select throws_ok(
  $$select public.complete_store_order('LOCAL-ACTIVATION-PENDING', null, null, 'Complete',
     44000, 'IQD', now(), pg_temp.activation_payload())$$,
  '22023', null, 'mismatched payment amount is rejected'
);
select throws_ok(
  $$select public.complete_store_order('LOCAL-ACTIVATION-PENDING', null, null, 'Complete',
     45000, 'USD', now(), pg_temp.activation_payload())$$,
  '22023', null, 'mismatched currency is rejected'
);
select throws_ok(
  $$select public.complete_store_order('LOCAL-ACTIVATION-UNKNOWN', null, null, 'Complete',
     45000, 'IQD', now(), pg_temp.activation_payload())$$,
  'P0002', null, 'unknown order is rejected'
);
select public.cancel_store_order('00000000-0000-4000-8000-000000000713', 'failed');
select throws_ok(
  $$select public.complete_store_order('LOCAL-ACTIVATION-REJECTED', null, null, 'Complete',
     45000, 'IQD', now(), pg_temp.activation_payload())$$,
  '22023', null, 'rejected order cannot be completed'
);
select is((select count(*) from public.store_entitlements where order_id in
  ('00000000-0000-4000-8000-000000000712', '00000000-0000-4000-8000-000000000713')),
  0::bigint, 'pending and rejected orders have no entitlement');

insert into public.store_entitlements (
  user_id, order_id, product_slug, activation_code_hash,
  activation_code_ciphertext, activation_code_iv, activation_code_preview
) values (
  '00000000-0000-4000-8000-000000000701', '00000000-0000-4000-8000-000000000712',
  'khizana', encode(extensions.digest('SARHTESTPENDING77778888', 'sha256'), 'hex'),
  'test-ciphertext', 'test-iv', '8888'
);

select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000701', true);
select is((public.redeem_store_activation_code('SARH-TEST-PENDING-7777-8888', 'khizana')->>'valid')::boolean,
  false, 'a code linked to an unpaid order cannot be activated');
select is((public.redeem_store_activation_code('SARH-TEST-LOCAL-7777-8888', 'khizana')->>'valid')::boolean,
  true, 'owner can activate matching product');
select is((public.redeem_store_activation_code('SARH-TEST-LOCAL-7777-8888', 'khizana')->>'valid')::boolean,
  true, 'repeating activation by the owner is idempotent');
select is((public.redeem_store_activation_code('SARH-TEST-LOCAL-7777-8888', 'dhura')->>'valid')::boolean,
  false, 'wrong product is rejected');
select is((public.redeem_store_activation_code('SARH-TEST-LOCAL-7777-8888', null)->>'valid')::boolean,
  false, 'missing product is rejected');
select is((public.redeem_store_activation_code('SARH-TEST-LOCAL-7777-9999', 'khizana')->>'valid')::boolean,
  false, 'unknown code is rejected');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000702', true);
select is((public.redeem_store_activation_code('SARH-TEST-LOCAL-7777-8888', 'khizana')->>'valid')::boolean,
  false, 'another user cannot activate the code');
update public.store_entitlements set status = 'revoked'
where order_id = '00000000-0000-4000-8000-000000000711';
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000701', true);
select is((public.redeem_store_activation_code('SARH-TEST-LOCAL-7777-8888', 'khizana')->>'valid')::boolean,
  false, 'revoked entitlement cannot be activated');
update public.store_entitlements set status = 'issued'
where order_id = '00000000-0000-4000-8000-000000000711';
update public.store_orders set status = 'refunded'
where id = '00000000-0000-4000-8000-000000000711';
select is((public.redeem_store_activation_code('SARH-TEST-LOCAL-7777-8888', 'khizana')->>'valid')::boolean,
  false, 'a refunded order cannot be activated even if entitlement status is inconsistent');
select set_config('request.jwt.claim.role', 'service_role', true);
select throws_ok(
  $$select public.complete_store_order('LOCAL-ACTIVATION-PAID', null, null, 'Complete',
     45000, 'IQD', now(), pg_temp.activation_payload())$$,
  '22023', null, 'replaying payment confirmation for a refunded order is rejected'
);
select is((select count(*) from public.store_entitlements where order_id =
  '00000000-0000-4000-8000-000000000711'), 1::bigint,
  'replaying a refunded order does not create another entitlement');
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '', true);
select throws_ok(
  $$select public.redeem_store_activation_code('SARH-TEST-LOCAL-7777-8888', 'khizana')$$,
  '42501', null, 'unauthenticated activation is rejected'
);
select ok(not has_table_privilege('authenticated', 'public.store_entitlements', 'select'),
  'authenticated users cannot directly read encrypted entitlement data');

select * from finish();
rollback;
