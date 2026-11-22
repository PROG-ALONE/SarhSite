create or replace function public.get_store_activation_email_statuses()
returns table(
  entitlement_id uuid, order_id uuid, product_slug text, license_status text,
  delivery_status text, attempts integer, last_attempt_at timestamptz, last_error text
)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.store_admins where user_id = auth.uid()
  ) then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  return query
  select e.id, e.order_id, e.product_slug, e.status, coalesce(q.status, 'not_queued'),
         coalesce(q.attempts, 0), q.last_attempt_at, q.last_error
  from public.store_entitlements e
  left join public.store_activation_email_outbox q on q.entitlement_id = e.id
  order by e.issued_at desc limit 100;
end;
$$;
