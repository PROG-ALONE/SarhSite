create or replace function public.redeem_store_activation_code(p_code text, p_product_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_hash text;
  v_order_id uuid;
  v_order public.store_orders%rowtype;
  v_entitlement public.store_entitlements%rowtype;
begin
  if v_user_id is null then
    raise exception 'سجّل الدخول أولاً.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_code, ''))) < 12 then
    return jsonb_build_object('valid', false, 'message', 'تحقق من رمز التفعيل وأعد المحاولة.');
  end if;
  v_hash := encode(extensions.digest(
    convert_to(regexp_replace(upper(btrim(p_code)), '[^A-Z0-9]', '', 'g'), 'UTF8'),
    'sha256'
  ), 'hex');
  select order_id into v_order_id
  from public.store_entitlements
  where activation_code_hash = v_hash;
  if not found then
    return jsonb_build_object('valid', false, 'message', 'الرمز لا يطابق هذا المنتج.');
  end if;

  select * into v_order
  from public.store_orders
  where id = v_order_id
  for update;
  select * into v_entitlement
  from public.store_entitlements
  where activation_code_hash = v_hash and order_id = v_order_id
  for update;
  if not found or v_entitlement.product_slug is distinct from p_product_slug then
    return jsonb_build_object('valid', false, 'message', 'الرمز لا يطابق هذا المنتج.');
  end if;
  if v_entitlement.user_id <> v_user_id or v_order.user_id <> v_user_id then
    return jsonb_build_object('valid', false, 'message', 'هذا الرمز مرتبط بحساب آخر.');
  end if;
  if v_entitlement.status = 'revoked' or v_order.status not in ('paid', 'partially_refunded') then
    return jsonb_build_object('valid', false, 'message', 'هذا الرمز غير متاح للتفعيل.');
  end if;
  update public.store_entitlements
  set status = 'activated', activated_at = coalesce(activated_at, now())
  where id = v_entitlement.id;
  return jsonb_build_object('valid', true, 'product_slug', p_product_slug, 'activated_at', coalesce(v_entitlement.activated_at, now()));
end;
$$;
