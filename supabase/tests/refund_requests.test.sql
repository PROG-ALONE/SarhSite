begin;

select plan(20);

create temporary table refund_test_state (
  key text primary key,
  request_id uuid not null
);
grant select on refund_test_state to authenticated;

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  (
    '00000000-0000-4000-8000-000000000101',
    'authenticated', 'authenticated', 'refund-owner@example.test', '',
    now(), '{}'::jsonb, '{}'::jsonb, now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000102',
    'authenticated', 'authenticated', 'refund-other@example.test', '',
    now(), '{}'::jsonb, '{}'::jsonb, now(), now()
  ),
  (
    '00000000-0000-4000-8000-000000000103',
    'authenticated', 'authenticated', 'refund-admin@example.test', '',
    now(), '{}'::jsonb, '{}'::jsonb, now(), now()
  );

insert into public.store_admins (user_id)
values ('00000000-0000-4000-8000-000000000103');

insert into public.store_orders (
  id, user_id, idempotency_key, status, subtotal_iqd, discount_iqd,
  total_iqd, wayl_reference_id, paid_at
) values
  (
    '00000000-0000-4000-8000-000000000201',
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000301',
    'paid', 14000, 4000, 10000, 'SARH-REFUND-TEST-1', now()
  ),
  (
    '00000000-0000-4000-8000-000000000202',
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000302',
    'paid', 14000, 4000, 10000, 'SARH-REFUND-TEST-2', now()
  );

insert into public.store_entitlements (
  user_id, order_id, product_slug, activation_code_hash,
  activation_code_ciphertext, activation_code_iv, activation_code_preview, status
) values
  (
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000201',
    'khizana', repeat('a', 64), 'ciphertext', 'iv', 'AAAA', 'activated'
  ),
  (
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000202',
    'khizana', repeat('b', 64), 'ciphertext', 'iv', 'BBBB', 'activated'
  );

select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);

select is(
  (public.submit_store_refund_request(
    '00000000-0000-4000-8000-000000000201', 'First partial refund request'
  ) ->> 'requested_amount_iqd')::integer,
  7000,
  'refund request uses 70 percent of the paid total after discount'
);

select is(
  (public.submit_store_refund_request(
    '00000000-0000-4000-8000-000000000201', 'Retry first partial refund request'
  ) ->> 'id')::uuid,
  (select id from public.store_refund_requests
   where order_id = '00000000-0000-4000-8000-000000000201'),
  'repeating an open request returns the same request'
);

select is(
  (select status from public.store_refund_requests
   where order_id = '00000000-0000-4000-8000-000000000201'),
  'submitted',
  'request starts submitted'
);

select is(
  (select status from public.store_entitlements
   where order_id = '00000000-0000-4000-8000-000000000201'),
  'activated',
  'submitting a request does not revoke the license'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000103', true);
select public.review_store_refund_request(
  (select id from public.store_refund_requests
   where order_id = '00000000-0000-4000-8000-000000000201'),
  'approved',
  null
);

select is(
  (select status from public.store_entitlements
   where order_id = '00000000-0000-4000-8000-000000000201'),
  'activated',
  'approving a request does not revoke the license'
);

select public.complete_store_refund_request(
  (select id from public.store_refund_requests
   where order_id = '00000000-0000-4000-8000-000000000201'),
  3000,
  'WAYL-REFUND-30'
);

select is(
  (select status from public.store_orders
   where id = '00000000-0000-4000-8000-000000000201'),
  'partially_refunded',
  'first 30 percent refund is recorded as partial'
);

select is(
  (select status from public.store_entitlements
   where order_id = '00000000-0000-4000-8000-000000000201'),
  'activated',
  'license stays active after the first partial refund'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
insert into refund_test_state (key, request_id)
select 'second', (public.submit_store_refund_request(
  '00000000-0000-4000-8000-000000000201', 'Second partial refund request'
) ->> 'id')::uuid;

select is(
  (select requested_amount_iqd from public.store_refund_requests
   where id = (select request_id from refund_test_state where key = 'second')),
  4000,
  'the next request is capped at the remaining amount under the 70 percent policy'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000103', true);
select public.review_store_refund_request(
  (select request_id from refund_test_state where key = 'second'), 'approved', null
);
select public.complete_store_refund_request(
  (select request_id from refund_test_state where key = 'second'), 4000, 'WAYL-REFUND-40'
);

select is(
(select status from public.store_orders
 where id = '00000000-0000-4000-8000-000000000201'),
'refunded',
'the order reaches refunded status at the cumulative 70 percent policy limit'
);

select is(
(select status from public.store_entitlements
 where order_id = '00000000-0000-4000-8000-000000000201'),
'revoked',
'the license is revoked after the actual refund reaches the 70 percent policy limit'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
select throws_ok(
'select public.submit_store_refund_request(' ||
  quote_literal('00000000-0000-4000-8000-000000000201') ||
  '::uuid, ''Request beyond the approved refund cap'')',
'22023',
null,
'a new refund request is rejected after reaching the 70 percent cap'
);

select is(
(select sum(actual_amount_iqd)::integer from public.store_refund_requests
 where order_id = '00000000-0000-4000-8000-000000000201'
   and status = 'completed'),
7000,
'the cumulative refund does not exceed 70 percent of the discounted amount paid'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
insert into refund_test_state (key, request_id)
select 'duplicate', (public.submit_store_refund_request(
  '00000000-0000-4000-8000-000000000202', 'Request for duplicate-reference test'
) ->> 'id')::uuid;
select is(
(select requested_amount_iqd from public.store_refund_requests
 where id = (select request_id from refund_test_state where key = 'duplicate')),
7000,
'a separate order has its own independent 70 percent refund limit'
);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000103', true);
select public.review_store_refund_request(
  (select request_id from refund_test_state where key = 'duplicate'), 'approved', null
);

select throws_ok(
  'select public.complete_store_refund_request((' ||
    quote_literal((select request_id::text from refund_test_state where key = 'duplicate')) ||
    ')::uuid, 7001, ''WAYL-REFUND-OVER-CAP'')',
  '22023',
  null,
  'an actual refund above the 70 percent cap is rejected even if submitted by an admin'
);

select throws_ok(
  'select public.complete_store_refund_request((' ||
    quote_literal((select request_id::text from refund_test_state where key = 'duplicate')) ||
    ')::uuid, 1000, ''WAYL-REFUND-30'')',
  '23505',
  null,
  'a processing reference cannot be recorded twice'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000102', true);
set local role authenticated;
select is(
  (select count(*)::integer from public.store_refund_requests),
  0,
  'another user cannot read refund requests'
);

select throws_ok(
  'select public.review_store_refund_request((' ||
    quote_literal((select request_id::text from refund_test_state where key = 'duplicate')) ||
    ')::uuid, ''approved'', null)',
  '42501',
  null,
  'a non-admin cannot review another users request'
);

select throws_ok(
  'select public.complete_store_refund_request((' ||
    quote_literal((select request_id::text from refund_test_state where key = 'duplicate')) ||
    ')::uuid, 1000, ''WAYL-NON-ADMIN'')',
  '42501',
  null,
  'a non-admin cannot complete a refund'
);

reset role;
select set_config('request.jwt.claim.role', 'service_role', true);
select is(
  (public.complete_store_order(
    'SARH-REFUND-TEST-2',
    'WAYL-LINK-TEST-2',
    'WAYL-CODE-TEST-2',
    'Complete',
    10000,
    'IQD',
    now(),
    '[]'::jsonb
  ) ->> 'duplicate')::boolean,
  true,
  'repeated payment confirmation is treated as an already completed order'
);

select is(
  (select count(*)::integer from public.store_entitlements
   where order_id = '00000000-0000-4000-8000-000000000202'),
  1,
  'repeated payment confirmation does not issue another license'
);

select * from finish();
rollback;
