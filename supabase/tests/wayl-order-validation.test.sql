begin;
select plan(10);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-4000-8000-000000000901', 'authenticated', 'authenticated',
  'wayl-order-test@example.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now());
insert into public.store_orders (id, user_id, idempotency_key, status, subtotal_iqd, total_iqd, wayl_reference_id)
values ('00000000-0000-4000-8000-000000000902', '00000000-0000-4000-8000-000000000901',
  '00000000-0000-4000-8000-000000000903', 'pending', 45000, 45000, 'LOCAL-WAYL-VALIDATION');
insert into public.store_order_items (order_id, product_slug, label, unit_price_iqd)
values ('00000000-0000-4000-8000-000000000902', 'khizana', 'منتج اختبار', 45000);
select set_config('request.jwt.claim.role', 'service_role', true);

create function pg_temp.payload(product text) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object(
    'product_slug', product, 'activation_code_hash', repeat('a',64),
    'activation_code_ciphertext', 'test-cipher', 'activation_code_iv', 'test-iv',
    'activation_code_preview', 'TEST'));
$$;

select throws_ok($$select public.complete_store_order('LOCAL-WAYL-VALIDATION', null, null, 'Complete',
  45000, 'IQD', now(), pg_temp.payload('dhura'))$$, '22023', null, 'wrong product rejected');
select throws_ok($$select public.complete_store_order('LOCAL-WAYL-VALIDATION', null, null, 'Pending',
  45000, 'IQD', now(), pg_temp.payload('khizana'))$$, '22023', null, 'pending rejected');
select throws_ok($$select public.complete_store_order('LOCAL-WAYL-VALIDATION', null, null, 'Processing',
  45000, 'IQD', now(), pg_temp.payload('khizana'))$$, '22023', null, 'processing rejected');
select throws_ok($$select public.complete_store_order('LOCAL-WAYL-VALIDATION', null, null, 'Cancelled',
  45000, 'IQD', now(), pg_temp.payload('khizana'))$$, '22023', null, 'cancelled rejected');
select throws_ok($$select public.complete_store_order('LOCAL-WAYL-VALIDATION', null, null, 'Rejected',
  45000, 'IQD', now(), pg_temp.payload('khizana'))$$, '22023', null, 'rejected rejected');
select throws_ok($$select public.complete_store_order('LOCAL-WAYL-VALIDATION', null, null, 'Returned',
  45000, 'IQD', now(), pg_temp.payload('khizana'))$$, '22023', null, 'returned rejected');
select throws_ok($$select public.complete_store_order('LOCAL-WAYL-VALIDATION', null, null, 'Complete',
  44000, 'IQD', now(), pg_temp.payload('khizana'))$$, '22023', null, 'wrong amount rejected');
select throws_ok($$select public.complete_store_order('LOCAL-WAYL-VALIDATION', null, null, 'Complete',
  45000, 'USD', now(), pg_temp.payload('khizana'))$$, '22023', null, 'wrong currency rejected');
select throws_ok($$select public.complete_store_order('LOCAL-WAYL-UNKNOWN', null, null, 'Complete',
  45000, 'IQD', now(), pg_temp.payload('khizana'))$$, 'P0002', null, 'unknown reference rejected');
select is((select count(*) from public.store_entitlements where
  order_id='00000000-0000-4000-8000-000000000902'), 0::bigint, 'invalid inputs issue no entitlement');

select * from finish();
rollback;
