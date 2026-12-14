-- =====================================================================
-- DP Park Sul · Ponto eletrônico · banco no Supabase
-- Rode este arquivo inteiro uma vez em: Supabase > SQL Editor > New query.
--
-- Princípios:
--  * A hora da marcação vem do servidor (now()), nunca do aparelho.
--  * Marcação registrada não é apagada nem alterada. Correções ficam em
--    "ajustes" e "abonos", com motivo, quem pediu e quem aprovou.
--  * Ninguém grava direto nas tabelas: toda gravação passa pelas funções
--    abaixo, que conferem quem está pedindo (colaborador ou RH).
--  * O colaborador só enxerga o que é dele. O RH enxerga tudo.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Configuração geral (uma linha só) ----------
create table if not exists public.config (
  id                  int primary key default 1 check (id = 1),
  local_lat           double precision,
  local_lng           double precision,
  raio_m              int  not null default 200,
  bloquear_fora       boolean not null default true,     -- fora do raio o ponto não é registrado
  endereco            text,
  ips_permitidos      text[] not null default '{}',   -- IP público da internet da imobiliária
  tolerancia_marcacao int  not null default 5,         -- minutos por marcação (CLT art. 58 §1º)
  tolerancia_dia      int  not null default 10,        -- limite no dia
  inicio_banco        date not null default '2026-12-04'
);
insert into public.config (id) values (1) on conflict do nothing;

-- ---------- Colaboradores ----------
create table if not exists public.colaboradores (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid unique references auth.users(id) on delete set null,
  email             text not null unique,
  nome              text not null,
  matricula         text,
  cargo             text,
  admissao          date not null,
  desligamento      date,
  saldo_inicial_min int  not null default 0,               -- saldo do banco em 03/12/2026, em minutos
  rh                boolean not null default false,
  ativo             boolean not null default true,
  criado_em         timestamptz not null default now()
);

-- ---------- Jornadas (com data de início, para guardar o histórico) ----------
-- colaborador_id vazio = jornada de toda a equipe. Uma jornada própria da pessoa vale por cima da geral.
-- dias: chave = dia da semana (0=dom ... 6=sáb); ini e fim = horário; intervalo = minutos de almoço.
create table if not exists public.jornadas (
  id             bigint generated always as identity primary key,
  colaborador_id uuid references public.colaboradores(id),
  vigente_desde  date not null,
  dias           jsonb not null,
  unique nulls not distinct (colaborador_id, vigente_desde)
);
insert into public.jornadas (colaborador_id, vigente_desde, dias) values
  (null, '2026-01-01', '{"1":{"ini":"08:00","fim":"17:48","intervalo":60},"2":{"ini":"08:00","fim":"17:48","intervalo":60},"3":{"ini":"08:00","fim":"17:48","intervalo":60},"4":{"ini":"08:00","fim":"17:48","intervalo":60},"5":{"ini":"08:00","fim":"17:48","intervalo":60}}'),
  (null, '2026-12-16', '{"1":{"ini":"08:30","fim":"18:00","intervalo":60},"2":{"ini":"08:30","fim":"18:00","intervalo":60},"3":{"ini":"08:30","fim":"18:00","intervalo":60},"4":{"ini":"08:30","fim":"18:00","intervalo":60},"5":{"ini":"08:30","fim":"17:30","intervalo":60}}')
on conflict do nothing;

-- ---------- Feriados ----------
create table if not exists public.feriados (
  data date primary key,
  nome text not null
);

-- ---------- Marcações (imutáveis) ----------
create sequence if not exists public.nsr_seq;
create table if not exists public.marcacoes (
  id             bigint generated always as identity primary key,
  nsr            bigint not null unique default nextval('public.nsr_seq'), -- nº do comprovante
  colaborador_id uuid not null references public.colaboradores(id),
  data           date not null,
  hora           time not null,
  registrado_em  timestamptz not null default now(),
  origem         text not null default 'app' check (origem in ('app','rh')),
  lat double precision, lng double precision, precisao_m int, distancia_m int,
  ip             text,
  dentro_local   boolean,          -- null = local ainda não configurado
  avaliacao      text check (avaliacao in ('aceita','desconsiderada')),
  avaliado_por   uuid, avaliado_em timestamptz,
  aparelho       text
);
create index if not exists marcacoes_colab_data on public.marcacoes (colaborador_id, data);

-- ---------- Ajustes de marcação ----------
create table if not exists public.ajustes (
  id             bigint generated always as identity primary key,
  colaborador_id uuid not null references public.colaboradores(id),
  data           date not null,
  ordem          smallint not null check (ordem between 1 and 4), -- 1 entrada, 2 saída intervalo, 3 volta, 4 saída
  hora           time,             -- null = retirar a marcação
  motivo         text not null check (length(motivo) between 3 and 300),
  status         text not null default 'pendente' check (status in ('pendente','aprovado','recusado')),
  pedido_por     uuid, pedido_em timestamptz not null default now(),
  decidido_por   uuid, decidido_em timestamptz
);
create index if not exists ajustes_colab_data on public.ajustes (colaborador_id, data);

-- ---------- Abonos (atestado, declaração etc.) ----------
create table if not exists public.abonos (
  id             bigint generated always as identity primary key,
  colaborador_id uuid not null references public.colaboradores(id),
  data           date not null,
  inicio         time,             -- inicio e fim vazios = dia inteiro
  fim            time,
  motivo         text not null check (motivo in ('Atestado médico','Declaração de comparecimento','Folga compensada','Licença','Outro')),
  observacao     text check (length(observacao) <= 300),
  anexo_drive_id text, anexo_nome text,
  status         text not null default 'pendente' check (status in ('pendente','aprovado','recusado')),
  pedido_por     uuid, pedido_em timestamptz not null default now(),
  decidido_por   uuid, decidido_em timestamptz,
  check ((inicio is null and fim is null) or (inicio is not null and fim is not null and fim > inicio))
);
create index if not exists abonos_colab_data on public.abonos (colaborador_id, data);

-- ---------- Trabalho em folga, fim de semana ou feriado ----------
create table if not exists public.autorizacoes_folga (
  colaborador_id uuid not null references public.colaboradores(id),
  data           date not null,
  status         text not null check (status in ('aprovado','recusado')),
  decidido_por   uuid, decidido_em timestamptz not null default now(),
  primary key (colaborador_id, data)
);

-- =====================================================================
-- Funções de apoio
-- =====================================================================
create or replace function public.meu_colaborador() returns uuid
language sql stable security definer set search_path = public as $$
  select id from colaboradores where user_id = auth.uid() and ativo
$$;

create or replace function public.sou_rh() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select rh from colaboradores where user_id = auth.uid() and ativo), false)
$$;

create or replace function public.hoje_sp() returns date
language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- No primeiro login, liga a conta ao cadastro pelo e-mail.
create or replace function public.vincular_conta() returns uuid
language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  update colaboradores set user_id = auth.uid()
   where user_id is null and ativo and lower(email) = lower(auth.jwt() ->> 'email')
   returning id into c;
  return coalesce(c, meu_colaborador());
end $$;

create or replace function public.exigir_rh() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not sou_rh() then raise exception 'Só o RH pode fazer isso.'; end if;
end $$;

-- =====================================================================
-- Bater ponto (colaborador)
-- =====================================================================
create or replace function public.bater_ponto(
  p_lat double precision default null, p_lng double precision default null,
  p_precisao int default null, p_aparelho text default null)
returns public.marcacoes
language plpgsql security definer set search_path = public as $$
declare
  c     uuid := meu_colaborador();
  agora timestamptz := now();
  d     date := (agora at time zone 'America/Sao_Paulo')::date;
  h     time := date_trunc('minute', agora at time zone 'America/Sao_Paulo')::time;
  n     int; ult timestamptz; cfg config; dist int; ip text; dentro boolean; r marcacoes;
begin
  if c is null then raise exception 'Seu usuário não está ligado a um colaborador ativo. Fale com o RH.'; end if;
  if p_lat is not null and (abs(p_lat) > 90 or abs(p_lng) > 180) then raise exception 'Localização inválida.'; end if;
  perform pg_advisory_xact_lock(hashtext(c::text));   -- evita clique duplo simultâneo

  select count(*), max(registrado_em) into n, ult
    from marcacoes where colaborador_id = c and data = d and coalesce(avaliacao,'') <> 'desconsiderada';
  if n >= 4 then raise exception 'As 4 marcações de hoje já foram feitas. Se precisar corrigir, peça um ajuste.'; end if;
  if ult is not null and agora - ult < interval '1 minute' then raise exception 'Você acabou de marcar. Espere 1 minuto.'; end if;

  select * into cfg from config where id = 1;
  ip := btrim(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1));
  if p_lat is not null and cfg.local_lat is not null then
    dist := round(2 * 6371000 * asin(sqrt(
              power(sin(radians(p_lat - cfg.local_lat) / 2), 2) +
              cos(radians(cfg.local_lat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - cfg.local_lng) / 2), 2))));
  end if;
  if cfg.local_lat is null and cardinality(cfg.ips_permitidos) = 0 then
    dentro := null;
  else
    dentro := (ip <> '' and ip = any(cfg.ips_permitidos))
           or (dist is not null and dist <= cfg.raio_m + least(coalesce(p_precisao, 0), 100));
  end if;
  if dentro is false and cfg.bloquear_fora then
    raise exception 'Você está fora da imobiliária%. O ponto só pode ser registrado no local. Se estava em serviço externo, peça um ajuste.',
      case when dist is not null then ' (a ' || dist || ' m)' else '' end;
  end if;

  insert into marcacoes (colaborador_id, data, hora, registrado_em, origem, lat, lng, precisao_m, distancia_m, ip, dentro_local, aparelho)
  values (c, d, h, agora, 'app', p_lat, p_lng, p_precisao, dist, nullif(ip, ''), dentro, left(p_aparelho, 160))
  returning * into r;
  return r;
end $$;

-- =====================================================================
-- Ajustes: o colaborador pede, o RH aprova. Quando o RH lança, já entra aprovado.
-- =====================================================================
create or replace function public.salvar_ajuste(
  p_colaborador uuid, p_data date, p_ordem int, p_hora time, p_motivo text)
returns public.ajustes
language plpgsql security definer set search_path = public as $$
declare rh boolean := sou_rh(); r ajustes;
begin
  if not rh and p_colaborador is distinct from meu_colaborador() then raise exception 'Sem permissão.'; end if;
  if p_data > hoje_sp() then raise exception 'Não dá para ajustar um dia futuro.'; end if;
  if not rh and p_hora is null then raise exception 'Informe o horário correto.'; end if;
  insert into ajustes (colaborador_id, data, ordem, hora, motivo, status, pedido_por, decidido_por, decidido_em)
  values (p_colaborador, p_data, p_ordem, p_hora, btrim(p_motivo),
          case when rh then 'aprovado' else 'pendente' end, auth.uid(),
          case when rh then auth.uid() end, case when rh then now() end)
  returning * into r;
  return r;
end $$;

create or replace function public.decidir_ajuste(p_id bigint, p_aprovar boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_rh();
  update ajustes set status = case when p_aprovar then 'aprovado' else 'recusado' end,
                     decidido_por = auth.uid(), decidido_em = now()
   where id = p_id and status = 'pendente';
end $$;

-- =====================================================================
-- Abonos: o colaborador envia (com anexo), o RH aprova. Quando o RH lança, já entra aprovado.
-- =====================================================================
create or replace function public.salvar_abono(
  p_colaborador uuid, p_data date, p_inicio time, p_fim time, p_motivo text,
  p_observacao text default null, p_anexo_drive_id text default null, p_anexo_nome text default null)
returns public.abonos
language plpgsql security definer set search_path = public as $$
declare rh boolean := sou_rh(); r abonos;
begin
  if not rh and p_colaborador is distinct from meu_colaborador() then raise exception 'Sem permissão.'; end if;
  if not rh and p_motivo in ('Atestado médico','Declaração de comparecimento') and p_anexo_drive_id is null then
    raise exception 'Anexe o atestado ou a declaração.';
  end if;
  insert into abonos (colaborador_id, data, inicio, fim, motivo, observacao, anexo_drive_id, anexo_nome,
                      status, pedido_por, decidido_por, decidido_em)
  values (p_colaborador, p_data, p_inicio, p_fim, p_motivo, nullif(btrim(p_observacao), ''), p_anexo_drive_id, p_anexo_nome,
          case when rh then 'aprovado' else 'pendente' end, auth.uid(),
          case when rh then auth.uid() end, case when rh then now() end)
  returning * into r;
  return r;
end $$;

create or replace function public.decidir_abono(p_id bigint, p_aprovar boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_rh();
  update abonos set status = case when p_aprovar then 'aprovado' else 'recusado' end,
                    decidido_por = auth.uid(), decidido_em = now()
   where id = p_id and status = 'pendente';
end $$;

-- =====================================================================
-- RH: avaliar marcação fora do local, autorizar trabalho em folga, lançar marcação
-- =====================================================================
create or replace function public.avaliar_marcacao(p_id bigint, p_aceitar boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_rh();
  update marcacoes set avaliacao = case when p_aceitar then 'aceita' else 'desconsiderada' end,
                       avaliado_por = auth.uid(), avaliado_em = now()
   where id = p_id;
end $$;

create or replace function public.decidir_folga(p_colaborador uuid, p_data date, p_aprovar boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_rh();
  insert into autorizacoes_folga (colaborador_id, data, status, decidido_por)
  values (p_colaborador, p_data, case when p_aprovar then 'aprovado' else 'recusado' end, auth.uid())
  on conflict (colaborador_id, data) do update
    set status = excluded.status, decidido_por = excluded.decidido_por, decidido_em = now();
end $$;

-- Ninguém executa nada sem estar logado.
revoke all on function public.bater_ponto, public.salvar_ajuste, public.decidir_ajuste, public.salvar_abono,
  public.decidir_abono, public.avaliar_marcacao, public.decidir_folga, public.vincular_conta,
  public.meu_colaborador, public.sou_rh, public.exigir_rh from public, anon;
grant execute on function public.bater_ponto, public.salvar_ajuste, public.decidir_ajuste, public.salvar_abono,
  public.decidir_abono, public.avaliar_marcacao, public.decidir_folga, public.vincular_conta,
  public.meu_colaborador, public.sou_rh to authenticated;

-- =====================================================================
-- Regras de leitura (RLS)
-- =====================================================================
alter table public.config             enable row level security;
alter table public.colaboradores      enable row level security;
alter table public.feriados           enable row level security;
alter table public.jornadas           enable row level security;
alter table public.marcacoes          enable row level security;
alter table public.ajustes            enable row level security;
alter table public.abonos             enable row level security;
alter table public.autorizacoes_folga enable row level security;

-- Leitura
drop policy if exists ler on public.config;             create policy ler on public.config             for select to authenticated using (true);
drop policy if exists ler on public.feriados;           create policy ler on public.feriados           for select to authenticated using (true);
drop policy if exists ler on public.jornadas;           create policy ler on public.jornadas           for select to authenticated using (colaborador_id is null or colaborador_id = meu_colaborador() or sou_rh());
drop policy if exists ler on public.colaboradores;      create policy ler on public.colaboradores      for select to authenticated using (user_id = auth.uid() or sou_rh());
drop policy if exists ler on public.marcacoes;          create policy ler on public.marcacoes          for select to authenticated using (colaborador_id = meu_colaborador() or sou_rh());
drop policy if exists ler on public.ajustes;            create policy ler on public.ajustes            for select to authenticated using (colaborador_id = meu_colaborador() or sou_rh());
drop policy if exists ler on public.abonos;             create policy ler on public.abonos             for select to authenticated using (colaborador_id = meu_colaborador() or sou_rh());
drop policy if exists ler on public.autorizacoes_folga; create policy ler on public.autorizacoes_folga for select to authenticated using (colaborador_id = meu_colaborador() or sou_rh());

-- Escrita direta só para o RH, e só em cadastro, configuração e feriados.
-- Marcações, ajustes, abonos e autorizações só mudam pelas funções acima.
drop policy if exists rh_grava on public.config;        create policy rh_grava on public.config        for update to authenticated using (sou_rh()) with check (sou_rh());
drop policy if exists rh_grava on public.feriados;      create policy rh_grava on public.feriados      for all    to authenticated using (sou_rh()) with check (sou_rh());
drop policy if exists rh_grava on public.jornadas;      create policy rh_grava on public.jornadas      for all    to authenticated using (sou_rh()) with check (sou_rh());
drop policy if exists rh_grava on public.colaboradores; create policy rh_grava on public.colaboradores for all    to authenticated using (sou_rh()) with check (sou_rh());

revoke all on all tables in schema public from anon;
-- O projeto foi criado sem dar acesso automático às tabelas novas: aqui o acesso é dado de forma explícita.
-- Quem decide as linhas que cada pessoa vê ou grava continua sendo o RLS acima.
grant usage on schema public to authenticated;
grant select on all tables in schema public to authenticated;
grant insert, update, delete on public.colaboradores, public.jornadas, public.feriados to authenticated;
grant update on public.config to authenticated;
grant usage on all sequences in schema public to authenticated;

-- =====================================================================
-- Feriados nacionais 2027 (acrescente os municipais e estaduais da sua cidade)
-- =====================================================================
insert into public.feriados (data, nome) values
  ('2026-12-25','Natal'),
  ('2027-01-01','Confraternização Universal'),
  ('2027-02-08','Carnaval (ponto facultativo)'),
  ('2027-02-09','Carnaval (ponto facultativo)'),
  ('2027-03-26','Paixão de Cristo'),
  ('2027-04-21','Tiradentes'),
  ('2027-05-01','Dia do Trabalho'),
  ('2027-05-27','Corpus Christi (ponto facultativo)'),
  ('2027-09-07','Independência do Brasil'),
  ('2027-10-12','Nossa Senhora Aparecida'),
  ('2027-11-02','Finados'),
  ('2027-11-15','Proclamação da República'),
  ('2027-11-20','Dia Nacional de Zumbi e da Consciência Negra'),
  ('2027-12-25','Natal')
on conflict do nothing;

-- Telefone e regime de trabalho (14/12/2026)
alter table public.colaboradores add column if not exists telefone text;
alter table public.colaboradores add column if not exists regime text not null default 'CLT';
-- Primeiro acesso: só quem a gestão cadastrou consegue criar conta
create or replace function public.hook_antes_de_criar_usuario(event jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.colaboradores
             where lower(email) = lower(event->'user'->>'email') and ativo) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403,
         'message', 'Tá sem acesso? Fale com a gerência.'));
end $$;
revoke execute on function public.hook_antes_de_criar_usuario(jsonb) from public, anon, authenticated;
grant execute on function public.hook_antes_de_criar_usuario(jsonb) to supabase_auth_admin;
grant usage on schema public to supabase_auth_admin;
grant select on public.colaboradores to supabase_auth_admin;

-- Acesso só de gestão (não bate ponto) (14/12/2026)
alter table public.colaboradores add column if not exists bate_ponto boolean not null default true;
