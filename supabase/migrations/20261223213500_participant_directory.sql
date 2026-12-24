create or replace view public.participant_directory
with (security_barrier = true)
as
select full_name, share_value
from public.participants
where active = true;

revoke all on public.participant_directory from public, anon, authenticated;
grant select on public.participant_directory to authenticated;
