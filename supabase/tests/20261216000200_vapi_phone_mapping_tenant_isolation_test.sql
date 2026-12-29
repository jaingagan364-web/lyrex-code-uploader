-- Febily Staging-only verification for Vapi phone-number tenant isolation.
-- Run in Febily-Staging after migration 20261211000300 has been applied.
-- Uses the existing Apex Style Studio mapping plus a synthetic QA Salon mapping.
-- No Vapi/Paddle API requests are made. All inserted rows are rolled back.

begin;

create temporary table febily_phone_mapping_tenant_isolation_test (
  existing_apex_mapping_preserved boolean,
  duplicate_phone_id_rejected boolean,
  duplicate_e164_rejected boolean,
  second_active_number_for_same_business_rejected boolean,
  separate_qa_business_number_allowed boolean,
  qa_active_mapping_count integer,
  disabled_mapping_rejected boolean
);

do $$
declare
  v_apex public.business_vapi_phone_numbers%rowtype;
  v_qa_business_id uuid;
  v_qa_business_count integer;
  v_pending_mapping_id uuid;
  v_duplicate_phone_id_rejected boolean := false;
  v_duplicate_e164_rejected boolean := false;
  v_second_active_rejected boolean := false;
  v_existing_apex_preserved boolean;
  v_qa_active_mapping_count integer;
  v_disabled_mapping_result jsonb;
  v_disabled_mapping_rejected boolean := false;
  v_synthetic_number_id text := 'febily-staging-isolation-' || gen_random_uuid()::text;
begin
  select *
    into v_apex
    from public.business_vapi_phone_numbers
    where phone_number = '+15413200014'
      and status = 'active';

  if not found then
    raise exception 'Expected existing active Apex Style Studio staging mapping +15413200014';
  end if;

  select count(*), (array_agg(id))[1]
    into v_qa_business_count, v_qa_business_id
    from public.businesses
    where business_name = 'Febily Sandbox QA Salon';

  if v_qa_business_count <> 1 then
    raise exception 'Expected exactly one Febily Sandbox QA Salon business, found %', v_qa_business_count;
  end if;

  if v_qa_business_id = v_apex.business_id then
    raise exception 'Apex Style Studio and Febily Sandbox QA Salon must remain separate businesses';
  end if;

  -- A Vapi provider ID cannot be claimed by another business, even as pending.
  begin
    insert into public.business_vapi_phone_numbers (
      business_id,
      vapi_phone_number_id,
      phone_number,
      provider,
      status
    )
    values (
      v_qa_business_id,
      v_apex.vapi_phone_number_id,
      '+14155550101',
      'vapi',
      'pending'
    );
  exception
    when unique_violation then
      v_duplicate_phone_id_rejected := true;
  end;

  -- An E.164 number cannot be represented by another provider ID or business.
  begin
    insert into public.business_vapi_phone_numbers (
      business_id,
      vapi_phone_number_id,
      phone_number,
      provider,
      status
    )
    values (
      v_qa_business_id,
      v_synthetic_number_id || '-duplicate-e164',
      v_apex.phone_number,
      'vapi',
      'pending'
    );
  exception
    when unique_violation then
      v_duplicate_e164_rejected := true;
  end;

  -- A business may prepare another mapping as pending, but cannot activate a
  -- second number while its first active number remains connected.
  insert into public.business_vapi_phone_numbers (
    business_id,
    vapi_phone_number_id,
    phone_number,
    provider,
    status
  )
  values (
    v_apex.business_id,
    v_synthetic_number_id || '-same-business',
    '+14155550102',
    'vapi',
    'pending'
  )
  returning id into v_pending_mapping_id;

  begin
    update public.business_vapi_phone_numbers
      set status = 'active',
          updated_at = now()
      where id = v_pending_mapping_id;
  exception
    when unique_violation then
      v_second_active_rejected := true;
  end;

  -- A distinct QA business can have its own active number concurrently with
  -- Apex. This is only a synthetic database row, not a real Vapi number.
  insert into public.business_vapi_phone_numbers (
    business_id,
    vapi_phone_number_id,
    phone_number,
    provider,
    status
  )
  values (
    v_qa_business_id,
    v_synthetic_number_id || '-qa',
    '+14155550103',
    'vapi',
    'active'
  );

  select exists (
    select 1
    from public.business_vapi_phone_numbers
    where id = v_apex.id
      and business_id = v_apex.business_id
      and vapi_phone_number_id = v_apex.vapi_phone_number_id
      and phone_number = v_apex.phone_number
      and status = 'active'
  )
  into v_existing_apex_preserved;

  select count(*)
    into v_qa_active_mapping_count
    from public.business_vapi_phone_numbers
    where business_id = v_qa_business_id
      and status = 'active';

  -- Owner disconnect disables the mapping. The same reservation RPC used by
  -- inbound assistant selection must then reject new calls before reserving minutes.
  update public.business_vapi_phone_numbers
    set status = 'disabled',
        updated_at = now()
    where id = v_apex.id
      and business_id = v_apex.business_id
      and status = 'active';

  v_disabled_mapping_result := public.reserve_vapi_inbound_call_minutes(
    v_apex.vapi_phone_number_id,
    v_apex.phone_number,
    'disconnect-isolation-' || gen_random_uuid()::text,
    null,
    null,
    null
  );
  v_disabled_mapping_rejected := v_disabled_mapping_result->>'state' = 'phone_not_linked';

  if not v_duplicate_phone_id_rejected
    or not v_duplicate_e164_rejected
    or not v_second_active_rejected
    or not v_existing_apex_preserved
    or not v_disabled_mapping_rejected
    or v_qa_active_mapping_count <> 1
  then
    raise exception
      'Phone mapping isolation failed: duplicate ID rejected %, duplicate E.164 rejected %, second active rejected %, Apex preserved %, disabled mapping rejected %, QA active count %',
      v_duplicate_phone_id_rejected,
      v_duplicate_e164_rejected,
      v_second_active_rejected,
      v_existing_apex_preserved,
      v_disabled_mapping_rejected,
      v_qa_active_mapping_count;
  end if;

  insert into febily_phone_mapping_tenant_isolation_test values (
    v_existing_apex_preserved,
    v_duplicate_phone_id_rejected,
    v_duplicate_e164_rejected,
    v_second_active_rejected,
    v_qa_active_mapping_count = 1,
    v_qa_active_mapping_count,
    v_disabled_mapping_rejected
  );
end
$$;

select * from febily_phone_mapping_tenant_isolation_test;

rollback;
