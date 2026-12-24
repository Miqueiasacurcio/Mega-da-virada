create type public.user_role as enum ('admin', 'participant');
create type public.payment_status as enum ('pending', 'paid', 'cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.user_role not null default 'participant',
  full_name text not null,
  avatar_url text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  full_name text not null,
  email text,
  payment_status public.payment_status not null default 'pending',
  share_value integer not null default 10000 check (share_value >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.games (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(id) on delete restrict,
  label text,
  closed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.game_numbers (
  game_id uuid not null references public.games(id) on delete cascade,
  number smallint not null check (number between 1 and 60),
  position smallint not null check (position between 1 and 6),
  primary key (game_id, number),
  unique (game_id, position)
);

create table public.lottery_results (
  id uuid primary key default gen_random_uuid(),
  draw_name text not null,
  draw_date timestamptz,
  numbers smallint[] not null,
  source text not null,
  source_url text,
  fetched_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'validated', 'published', 'rejected')),
  validated_by uuid references auth.users(id),
  validated_at timestamptz,
  created_at timestamptz not null default now(),
  check (cardinality(numbers) = 6),
  check (numbers @> '{}'::smallint[])
);

create table public.game_checks (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  result_id uuid not null references public.lottery_results(id) on delete cascade,
  hits smallint not null check (hits between 0 and 6),
  prize_tier text check (prize_tier in ('none', 'quadra', 'quina', 'sena')),
  created_at timestamptz not null default now(),
  unique (game_id, result_id)
);

create table public.settings (
  key text primary key,
  value jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(id) on delete cascade,
  amount integer not null check (amount >= 0),
  status public.payment_status not null default 'pending',
  proof_url text,
  recorded_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id),
  action text not null,
  entity text,
  entity_id text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index participants_user_id_idx on public.participants(user_id);
create index participants_payment_idx on public.participants(payment_status);
create index games_participant_idx on public.games(participant_id);
create index game_checks_result_idx on public.game_checks(result_id);
create index lottery_results_status_idx on public.lottery_results(status);
create index audit_logs_created_idx on public.audit_logs(created_at desc);

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and active
  );
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, role, full_name)
  values (new.id, 'participant', coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)));
  return new;
end;
$$;

create or replace trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.participants enable row level security;
alter table public.games enable row level security;
alter table public.game_numbers enable row level security;
alter table public.lottery_results enable row level security;
alter table public.game_checks enable row level security;
alter table public.settings enable row level security;
alter table public.payments enable row level security;
alter table public.audit_logs enable row level security;

create policy profiles_self on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy profiles_admin_update on public.profiles for update using (public.is_admin()) with check (public.is_admin());

create policy participants_read on public.participants for select using (public.is_admin() or user_id = auth.uid());
create policy participants_admin_insert on public.participants for insert with check (public.is_admin());
create policy participants_admin_update on public.participants for update using (public.is_admin()) with check (public.is_admin());
create policy participants_admin_delete on public.participants for delete using (public.is_admin());

create policy games_read on public.games for select using (auth.role() = 'authenticated');
create policy games_admin_insert on public.games for insert with check (public.is_admin());
create policy games_admin_update on public.games for update using (public.is_admin()) with check (public.is_admin());
create policy games_admin_delete on public.games for delete using (public.is_admin() and closed = false);

create policy game_numbers_read on public.game_numbers for select using (auth.role() = 'authenticated');
create policy game_numbers_admin_insert on public.game_numbers for insert with check (public.is_admin());
create policy game_numbers_admin_update on public.game_numbers for update using (public.is_admin()) with check (public.is_admin());
create policy game_numbers_admin_delete on public.game_numbers for delete using (public.is_admin());

create policy published_results_read on public.lottery_results for select using (status = 'published' or public.is_admin());
create policy results_admin_insert on public.lottery_results for insert with check (public.is_admin());
create policy results_admin_update on public.lottery_results for update using (public.is_admin()) with check (public.is_admin());

create policy published_checks_read on public.game_checks for select using (
  public.is_admin() or exists (
    select 1 from public.lottery_results r
    where r.id = game_checks.result_id and r.status = 'published'
  )
);
create policy checks_admin_insert on public.game_checks for insert with check (public.is_admin());
create policy checks_admin_update on public.game_checks for update using (public.is_admin()) with check (public.is_admin());

create policy settings_read on public.settings for select using (true);
create policy settings_admin_write on public.settings for all using (public.is_admin()) with check (public.is_admin());

create policy payments_read on public.payments for select using (
  public.is_admin() or exists (
    select 1 from public.participants p where p.id = payments.participant_id and p.user_id = auth.uid()
  )
);
create policy payments_admin_write on public.payments for all using (public.is_admin()) with check (public.is_admin());

create policy audit_admin on public.audit_logs for select using (public.is_admin());
create policy audit_admin_insert on public.audit_logs for insert with check (public.is_admin());

insert into public.settings (key, value) values
  ('draw', '{"date":"2027-01-01T11:00:00-03:00","whatsapp_url":"https://chat.whatsapp.com/FR3t5syrSdc0LFA2HB7Kkq?s=cl&p=a&iam=2"}'),
  ('bolao', '{"name":"BOLÃO DA VIRADA 2026","share_value":10000}');

create or replace function public.conference_result(p_result_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_numbers smallint[];
begin
  if not public.is_admin() then
    raise exception 'Apenas administradores podem conferir resultados';
  end if;

  select numbers into v_numbers
  from public.lottery_results
  where id = p_result_id;

  if v_numbers is null then
    raise exception 'Resultado não encontrado';
  end if;

  insert into public.game_checks (game_id, result_id, hits, prize_tier)
  select
    g.id,
    p_result_id,
    (select count(*)::smallint
       from public.game_numbers gn
       where gn.game_id = g.id and gn.number = any(v_numbers)),
    case
      when (select count(*)::smallint
              from public.game_numbers gn
              where gn.game_id = g.id and gn.number = any(v_numbers)) = 6 then 'sena'
      when (select count(*)::smallint
              from public.game_numbers gn
              where gn.game_id = g.id and gn.number = any(v_numbers)) = 5 then 'quina'
      when (select count(*)::smallint
              from public.game_numbers gn
              where gn.game_id = g.id and gn.number = any(v_numbers)) = 4 then 'quadra'
      else 'none'
    end
  from public.games g
  on conflict (game_id, result_id) do update
  set hits = excluded.hits, prize_tier = excluded.prize_tier;

  update public.lottery_results
  set status = 'validated',
      validated_by = auth.uid(),
      validated_at = now()
  where id = p_result_id;

  insert into public.audit_logs (actor_id, action, entity, entity_id, metadata)
  values (auth.uid(), 'conference_result', 'lottery_results', p_result_id::text,
          jsonb_build_object('numbers', v_numbers));
end;
$$;

create or replace function public.publish_result(p_result_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Apenas administradores podem publicar resultados';
  end if;

  update public.lottery_results
  set status = 'published',
      validated_by = coalesce(validated_by, auth.uid()),
      validated_at = coalesce(validated_at, now())
  where id = p_result_id
    and status = 'validated';

  if not found then
    raise exception 'O resultado precisa ser conferido antes da publicação';
  end if;

  insert into public.audit_logs (actor_id, action, entity, entity_id)
  values (auth.uid(), 'publish_result', 'lottery_results', p_result_id::text);
end;
$$;

grant usage on schema public to authenticated;
grant usage on schema public to service_role;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.participants to authenticated;
grant select, insert, update, delete on public.games to authenticated;
grant select, insert, update, delete on public.game_numbers to authenticated;
grant select, insert, update on public.lottery_results to authenticated;
grant select on public.lottery_results to anon;
grant select, insert, update on public.game_checks to authenticated;
grant select, insert, update, delete on public.settings to authenticated;
grant select on public.settings to anon;
grant select, insert, update, delete on public.payments to authenticated;
grant select, insert on public.audit_logs to authenticated;
grant all privileges on all tables in schema public to service_role;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_admin() to anon;
revoke execute on function public.conference_result(uuid) from public, anon;
grant execute on function public.conference_result(uuid) to authenticated;
revoke execute on function public.publish_result(uuid) from public, anon;
grant execute on function public.publish_result(uuid) to authenticated;
