-- =====================================================================
-- DP Park Sul · parte 2: holerites com visto, folha de ponto assinada, férias e exames
-- Rode depois do schema.sql. Pode rodar de novo sem problema.
-- =====================================================================

-- ---------- Holerites (um PDF por mês, já unificado pelo Financeiro) ----------
create table if not exists public.documentos (
  id             bigserial primary key,
  colaborador_id uuid not null references public.colaboradores(id) on delete cascade,
  tipo           text not null check (tipo in ('Holerite', 'Férias', '13º salário')),
  ano            int  not null check (ano between 2020 and 2100),
  mes            int  check (mes between 1 and 12),
  drive_id       text not null,
  nome           text not null,
  enviado_por    uuid default auth.uid(),
  enviado_em     timestamptz not null default now()
);
create unique index if not exists documentos_unico on public.documentos (colaborador_id, tipo, ano, coalesce(mes, 0));

-- ---------- Visto do colaborador no holerite ----------
create table if not exists public.vistos (
  documento_id   bigint primary key references public.documentos(id) on delete cascade,
  colaborador_id uuid not null references public.colaboradores(id) on delete cascade,
  de_acordo      boolean not null,
  obs            text,
  assinatura     text not null,          -- imagem da assinatura (data:image/png)
  aparelho       text,
  em             timestamptz not null default now()
);

-- ---------- Folha de ponto assinada (uma por mês) ----------
create table if not exists public.folhas (
  colaborador_id uuid not null references public.colaboradores(id) on delete cascade,
  ym             text not null check (ym ~ '^\d{4}-\d{2}$'),
  assinatura     text not null,
  resumo         jsonb,
  aparelho       text,
  drive_id       text,
  em             timestamptz not null default now(),
  primary key (colaborador_id, ym)
);

-- ---------- Férias e exames (lançados pela gestão) ----------
create table if not exists public.ferias (
  id             bigserial primary key,
  colaborador_id uuid not null references public.colaboradores(id) on delete cascade,
  inicio         date not null,
  dias           int  not null check (dias between 1 and 30),
  tipo           text not null default 'gozo' check (tipo in ('gozo', 'venda')),
  status         text not null default 'Informado' check (status in ('Informado', 'Aprovado', 'Agendado')),
  obs            text
);
create table if not exists public.exames (
  id             bigserial primary key,
  colaborador_id uuid not null references public.colaboradores(id) on delete cascade,
  tipo           text not null check (tipo in ('Admissional', 'Periódico', 'Retorno ao trabalho', 'Mudança de função', 'Demissional')),
  data           date not null,
  validade_meses int  not null default 12 check (validade_meses between 0 and 60)
);

-- ---------- Funções ----------
create or replace function public.dar_visto(p_documento bigint, p_de_acordo boolean, p_obs text, p_assinatura text, p_aparelho text)
returns void language plpgsql security definer set search_path = public as $$
declare d documentos;
begin
  select * into d from documentos where id = p_documento;
  if d.id is null or d.colaborador_id is distinct from meu_colaborador() then raise exception 'Documento não encontrado.'; end if;
  if p_assinatura is null or p_assinatura !~ '^data:image/png;base64,' or length(p_assinatura) > 400000 then raise exception 'Assine no quadro antes de salvar.'; end if;
  if not p_de_acordo and coalesce(btrim(p_obs), '') = '' then raise exception 'Conte o que está errado.'; end if;
  insert into vistos (documento_id, colaborador_id, de_acordo, obs, assinatura, aparelho)
  values (d.id, d.colaborador_id, p_de_acordo, left(p_obs, 500), p_assinatura, left(p_aparelho, 300))
  on conflict (documento_id) do nothing;
  if not found then raise exception 'Este documento já tem o seu visto.'; end if;
end $$;

create or replace function public.assinar_folha(p_ym text, p_assinatura text, p_resumo jsonb, p_aparelho text)
returns void language plpgsql security definer set search_path = public as $$
declare c uuid := meu_colaborador();
begin
  if c is null then raise exception 'Faça login de novo.'; end if;
  if p_ym !~ '^\d{4}-\d{2}$' or p_ym >= to_char(hoje_sp(), 'YYYY-MM') then raise exception 'Só dá para assinar meses que já fecharam.'; end if;
  if p_assinatura is null or p_assinatura !~ '^data:image/png;base64,' or length(p_assinatura) > 400000 then raise exception 'Assine no quadro antes de salvar.'; end if;
  insert into folhas (colaborador_id, ym, assinatura, resumo, aparelho) values (c, p_ym, p_assinatura, p_resumo, left(p_aparelho, 300))
  on conflict (colaborador_id, ym) do nothing;
  if not found then raise exception 'Esta folha já foi assinada.'; end if;
end $$;

-- Guarda o id do PDF no Drive depois que o arquivo é gerado.
create or replace function public.folha_no_drive(p_colaborador uuid, p_ym text, p_drive_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_colaborador is distinct from meu_colaborador() and not sou_rh() then raise exception 'Sem permissão.'; end if;
  if p_drive_id !~ '^[A-Za-z0-9_-]{10,100}$' then raise exception 'Arquivo inválido.'; end if;
  -- Folha assinada fica travada: o PDF é guardado uma vez só e não pode ser trocado.
  update folhas set drive_id = p_drive_id where colaborador_id = p_colaborador and ym = p_ym and drive_id is null;
  if not found and not exists (select 1 from folhas where colaborador_id = p_colaborador and ym = p_ym and drive_id = p_drive_id) then
    raise exception 'Esta folha já está assinada e guardada. Ela não pode ser trocada.';
  end if;
end $$;

revoke all on function public.dar_visto, public.assinar_folha, public.folha_no_drive from public, anon;
grant execute on function public.dar_visto, public.assinar_folha, public.folha_no_drive to authenticated;

-- ---------- Regras de acesso ----------
alter table public.documentos enable row level security;
alter table public.vistos     enable row level security;
alter table public.folhas     enable row level security;
alter table public.ferias     enable row level security;
alter table public.exames     enable row level security;

drop policy if exists ler on public.documentos; create policy ler on public.documentos for select to authenticated using (colaborador_id = meu_colaborador() or sou_rh());
drop policy if exists ler on public.vistos;     create policy ler on public.vistos     for select to authenticated using (colaborador_id = meu_colaborador() or sou_rh());
drop policy if exists ler on public.folhas;     create policy ler on public.folhas     for select to authenticated using (colaborador_id = meu_colaborador() or sou_rh());
drop policy if exists ler on public.ferias;     create policy ler on public.ferias     for select to authenticated using (colaborador_id = meu_colaborador() or sou_rh());
drop policy if exists ler on public.exames;     create policy ler on public.exames     for select to authenticated using (colaborador_id = meu_colaborador() or sou_rh());

drop policy if exists rh_grava on public.documentos; create policy rh_grava on public.documentos for all to authenticated using (sou_rh()) with check (sou_rh());
drop policy if exists rh_grava on public.ferias;     create policy rh_grava on public.ferias     for all to authenticated using (sou_rh()) with check (sou_rh());
drop policy if exists rh_grava on public.exames;     create policy rh_grava on public.exames     for all to authenticated using (sou_rh()) with check (sou_rh());

grant select on public.documentos, public.vistos, public.folhas, public.ferias, public.exames to authenticated;
grant insert, update, delete on public.documentos, public.ferias, public.exames to authenticated;
grant usage on all sequences in schema public to authenticated;
-- O script do Drive lê com a chave secreta (service_role).
grant select on public.documentos, public.vistos, public.folhas, public.ferias, public.exames to service_role;

-- Os dados da equipe (férias e exames iniciais) ficam fora do GitHub, que é público.

-- O script do Drive também lê colaboradores e o ponto (só leitura).
grant usage on schema public to service_role;
grant select on public.colaboradores, public.marcacoes, public.ajustes, public.abonos to service_role;

-- Folha travada: o script do Drive grava o id do PDF uma única vez (só onde ainda está vazio).
grant update (drive_id) on public.folhas to service_role;

-- Resumo do dia por e-mail: o script do Drive lê a jornada, os feriados e as folgas para calcular o saldo.
grant select on public.config, public.jornadas, public.feriados, public.autorizacoes_folga to service_role;

-- Revisão de 14/12: visitante sem login não tem nenhuma permissão nestas tabelas.
revoke all on public.documentos, public.exames, public.ferias, public.folhas, public.vistos from anon;
revoke execute on function public.rls_auto_enable() from anon, public;
