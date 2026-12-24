grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;

create or replace function public.delete_participant_records(p_participant_id uuid, p_actor_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid;
  v_deleted_games integer;
begin
  if not exists (
    select 1
    from public.profiles
    where id = p_actor_id and role = 'admin' and active
  ) then
    raise exception 'Somente administradores ativos podem excluir participantes.';
  end if;

  select user_id
  into v_user_id
  from public.participants
  where id = p_participant_id
  for update;

  if not found then
    raise exception 'Participante não encontrado.';
  end if;

  if v_user_id is not null and exists (
    select 1
    from public.profiles
    where id = v_user_id and role <> 'participant'
  ) then
    raise exception 'Não é permitido excluir uma conta administrativa como participante.';
  end if;

  delete from public.games where participant_id = p_participant_id;
  get diagnostics v_deleted_games = row_count;
  delete from public.participants where id = p_participant_id;

  insert into public.audit_logs (actor_id, action, entity, entity_id, metadata)
  values (
    p_actor_id,
    'delete_participant',
    'participants',
    p_participant_id::text,
    jsonb_build_object('games_deleted', v_deleted_games)
  );
end;
$$;

revoke all on function public.delete_participant_records(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_participant_records(uuid, uuid) to service_role;
