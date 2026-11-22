create or replace function public.enforce_store_refund_policy()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_paid_amount integer;
  v_refunded_amount integer;
  v_refund_limit integer;
begin
  select total_iqd
  into v_paid_amount
  from public.store_orders
  where id = new.order_id;
  if not found then
    raise exception 'لم يُعثر على الطلب المرتبط بالاسترجاع.' using errcode = 'P0002';
  end if;

  v_refund_limit := floor(v_paid_amount * 0.70)::integer;

  select coalesce(sum(actual_amount_iqd), 0)::integer
  into v_refunded_amount
  from public.store_refund_requests
  where order_id = new.order_id
    and status = 'completed'
    and id is distinct from new.id;

  if tg_op = 'INSERT' then
    new.requested_amount_iqd := v_refund_limit - v_refunded_amount;
    if new.requested_amount_iqd <= 0 then
      raise exception 'بلغ الطلب سقف الاسترجاع المعتمد.' using errcode = '22023';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.status = 'completed' then
    raise exception 'لا يمكن تعديل استرجاع مكتمل.' using errcode = '22023';
  end if;

  if new.status = 'completed'
     and (new.actual_amount_iqd is null
       or new.actual_amount_iqd <= 0
       or new.actual_amount_iqd > v_refund_limit - v_refunded_amount) then
    raise exception 'يتجاوز المبلغ سقف الاسترجاع المعتمد البالغ 70%% من المدفوع.' using errcode = '22023';
  end if;

  return new;
end;
$$;

drop trigger if exists store_refund_requests_enforce_policy
  on public.store_refund_requests;
create trigger store_refund_requests_enforce_policy
  before insert or update of status, actual_amount_iqd
  on public.store_refund_requests
  for each row execute function public.enforce_store_refund_policy();

create or replace function public.normalize_store_refund_order_status()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_refunded_amount integer;
  v_refund_limit integer;
begin
  if new.status <> 'partially_refunded' then
    return new;
  end if;

  v_refund_limit := floor(new.total_iqd * 0.70)::integer;
  select coalesce(sum(actual_amount_iqd), 0)::integer
  into v_refunded_amount
  from public.store_refund_requests
  where order_id = new.id and status = 'completed';

  if v_refunded_amount >= v_refund_limit then
    new.status := 'refunded';
  end if;
  return new;
end;
$$;

drop trigger if exists store_orders_normalize_refund_status
  on public.store_orders;
create trigger store_orders_normalize_refund_status
  before update of status on public.store_orders
  for each row execute function public.normalize_store_refund_order_status();

create or replace function public.revoke_store_entitlements_at_refund_limit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_refunded_amount integer;
begin
  if new.status <> 'refunded' or old.status = 'refunded' then
    return new;
  end if;

  select coalesce(sum(actual_amount_iqd), 0)::integer
  into v_refunded_amount
  from public.store_refund_requests
  where order_id = new.id and status = 'completed';

  if v_refunded_amount >= floor(new.total_iqd * 0.70)::integer then
    update public.store_entitlements
    set status = 'revoked'
    where order_id = new.id and status <> 'revoked';
  end if;
  return new;
end;
$$;

drop trigger if exists store_orders_revoke_entitlements_at_refund_limit
  on public.store_orders;
create trigger store_orders_revoke_entitlements_at_refund_limit
  after update of status on public.store_orders
  for each row execute function public.revoke_store_entitlements_at_refund_limit();

revoke all on function public.enforce_store_refund_policy() from public;
revoke all on function public.normalize_store_refund_order_status() from public;
revoke all on function public.revoke_store_entitlements_at_refund_limit() from public;
