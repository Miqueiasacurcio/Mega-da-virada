create or replace function public.reset_unpublished_result(p_result_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  if not public.is_admin() then
    raise exception 'Apenas administradores podem resetar um teste.';
  end if;

  select status
  into v_status
  from public.lottery_results
  where id = p_result_id
  for update;

  if not found then
    raise exception 'Resultado não encontrado.';
  end if;

  if v_status = 'published' then
    raise exception 'Um resultado publicado não pode ser resetado por esta opção.';
  end if;

  if v_status not in ('pending', 'validated') then
    raise exception 'Somente resultados pendentes ou conferidos podem ser resetados.';
  end if;

  delete from public.game_checks where result_id = p_result_id;
  delete from public.lottery_results where id = p_result_id;

  insert into public.audit_logs (actor_id, action, entity, entity_id)
  values (auth.uid(), 'reset_unpublished_result', 'lottery_results', p_result_id::text);
end;
$$;

revoke execute on function public.reset_unpublished_result(uuid) from public, anon;
grant execute on function public.reset_unpublished_result(uuid) to authenticated;
