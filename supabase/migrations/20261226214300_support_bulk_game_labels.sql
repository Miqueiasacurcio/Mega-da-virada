create or replace function public.create_games_bulk(p_participant_id uuid, p_games jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game jsonb;
  v_game_numbers jsonb;
  v_game_label text;
  v_number jsonb;
  v_number_text text;
  v_number_value integer;
  v_numbers smallint[];
  v_unique_numbers integer;
  v_game_id uuid;
  v_game_count integer;
begin
  if not public.is_admin() then
    raise exception 'Apenas administradores ativos podem cadastrar jogos.';
  end if;

  if not exists (
    select 1
    from public.participants
    where id = p_participant_id and active
  ) then
    raise exception 'Selecione um participante ativo.';
  end if;

  if jsonb_typeof(p_games) is distinct from 'array' then
    raise exception 'A lista de jogos precisa ser um array.';
  end if;

  v_game_count := jsonb_array_length(p_games);
  if v_game_count < 1 or v_game_count > 100 then
    raise exception 'Cadastre entre 1 e 100 jogos por lote.';
  end if;

  for v_game in
    select value from jsonb_array_elements(p_games)
  loop
    v_game_label := null;
    if jsonb_typeof(v_game) = 'array' then
      v_game_numbers := v_game;
    elsif jsonb_typeof(v_game) = 'object' then
      v_game_numbers := v_game -> 'numbers';
      if jsonb_typeof(v_game_numbers) is distinct from 'array' then
        raise exception 'Cada jogo precisa conter de 6 a 20 dezenas.';
      end if;
      if v_game ? 'label' and jsonb_typeof(v_game -> 'label') not in ('string', 'null') then
        raise exception 'A identificação do jogo deve ser um texto.';
      end if;
      v_game_label := nullif(btrim(v_game ->> 'label'), '');
      if char_length(v_game_label) > 80 then
        raise exception 'A identificação do jogo deve ter no máximo 80 caracteres.';
      end if;
    else
      raise exception 'Cada jogo precisa conter de 6 a 20 dezenas.';
    end if;

    if jsonb_array_length(v_game_numbers) < 6 or jsonb_array_length(v_game_numbers) > 20 then
      raise exception 'Cada jogo precisa conter de 6 a 20 dezenas.';
    end if;

    v_numbers := array[]::smallint[];
    for v_number in
      select value from jsonb_array_elements(v_game_numbers)
    loop
      if jsonb_typeof(v_number) <> 'number' then
        raise exception 'As dezenas devem ser números inteiros entre 1 e 60.';
      end if;

      v_number_text := v_number #>> '{}';
      if v_number_text !~ '^[0-9]{1,2}$' then
        raise exception 'As dezenas devem ser números inteiros entre 1 e 60.';
      end if;

      v_number_value := v_number_text::integer;
      if v_number_value < 1 or v_number_value > 60 then
        raise exception 'As dezenas devem estar entre 1 e 60.';
      end if;
      v_numbers := array_append(v_numbers, v_number_value::smallint);
    end loop;

    select count(distinct value)
    into v_unique_numbers
    from unnest(v_numbers) as entered(value);
    if v_unique_numbers <> array_length(v_numbers, 1) then
      raise exception 'Cada jogo precisa ter dezenas diferentes.';
    end if;

    select array_agg(value order by value)
    into v_numbers
    from unnest(v_numbers) as entered(value);

    insert into public.games (participant_id, label)
    values (p_participant_id, v_game_label)
    returning id into v_game_id;

    insert into public.game_numbers (game_id, number, position)
    select v_game_id, entered.value, entered.ordinal::smallint
    from unnest(v_numbers) with ordinality as entered(value, ordinal);
  end loop;

  insert into public.audit_logs (actor_id, action, entity, entity_id, metadata)
  values (
    auth.uid(),
    'create_games_bulk',
    'participants',
    p_participant_id::text,
    jsonb_build_object('game_count', v_game_count)
  );

  return v_game_count;
end;
$$;

revoke execute on function public.create_games_bulk(uuid, jsonb) from public, anon;
grant execute on function public.create_games_bulk(uuid, jsonb) to authenticated;
