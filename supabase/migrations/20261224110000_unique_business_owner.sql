-- Enforce one Febily business profile per authenticated owner.
-- The setup API performs a friendly lookup before insert, but that lookup is
-- not a concurrency primitive. This unique index makes the invariant atomic.

do $business_owner_unique_preflight$
begin
  if exists (
    select 1
    from public.businesses
    where owner_id is not null
    group by owner_id
    having count(*) > 1
  ) then
    raise exception
      'Cannot create businesses_owner_id_unique: duplicate non-null owner_id values require manual review.';
  end if;
end;
$business_owner_unique_preflight$;

create unique index if not exists businesses_owner_id_unique
  on public.businesses (owner_id);

comment on index public.businesses_owner_id_unique is
  'Enforces one Febily business profile per authenticated owner and prevents concurrent first-time setup from creating duplicate profiles.';
