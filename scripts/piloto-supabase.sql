-- Executar uma vez como postgres no projeto dedicado e vazio, após 001 a 007.
-- Mantém os dois ambientes de demonstração sem senhas ou sessões pré-criadas.
do $$
declare
  oficina uuid;
  unidade uuid;
  cliente uuid;
  frota uuid;
  marca uuid;
begin
  if exists (select 1 from syswork.organizations)
     or exists (select 1 from syswork.accounts) then
    raise exception 'O piloto requer uma instalação vazia';
  end if;
  insert into syswork.organizations(name, slug, segment)
    values ('Oficina Piloto', 'piloto-oficina', 'oficina') returning id into oficina;
  insert into syswork.branches(tenant, name)
    values (oficina, 'Central') returning id into unidade;
  insert into syswork.customers(tenant, branch, name)
    values (oficina, unidade, 'Cliente de demonstração') returning id into cliente;
  insert into syswork.vehicles(tenant, branch, customer, plate, model)
    values (oficina, unidade, cliente, 'DEM0A01', 'Veículo de demonstração');
  insert into syswork.services(tenant, branch, name, price) values
    (oficina, unidade, 'Alinhamento dianteiro', 15000),
    (oficina, unidade, 'Balanceamento', 4500);

  insert into syswork.organizations(name, slug, segment)
    values ('Transportadora Piloto', 'piloto-frota', 'transportadora') returning id into frota;
  insert into syswork.branches(tenant, name) values (frota, 'Matriz');
  insert into syswork.tire_brands(name) values ('Marca Piloto') returning id into marca;
  insert into syswork.tire_models(brand, name) values (marca, 'Modelo Demo');
  insert into syswork.tire_sizes(name) values ('295/80 R22.5');
  insert into syswork.retreaders(name) values ('Recapadora Piloto');
end $$;

-- Apenas o operador do projeto gera links, dentro do SQL Editor do Supabase.
-- A aplicação só conhece o contrato normal de resgate de convites.
create function syswork.primeiro_acesso()
returns table(empresa text, login text, link text)
language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare
  unidade record;
  segredo text;
  convite uuid;
begin
  if current_user <> 'postgres' then
    raise exception 'Acesso restrito' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('syswork.primeiro_acesso', 0));
  for unidade in
    select o.id tenant, b.id branch, o.name, p.email
    from (values
      ('piloto-oficina','Central','admin@oficina.example'),
      ('piloto-frota','Matriz','admin@frota.example')
    ) as p(slug, filial, email)
    join syswork.organizations o on o.slug=p.slug and o.active
    join syswork.branches b on b.tenant=o.id and b.name=p.filial and b.active
    order by o.slug desc
  loop
    -- Uma reemissão invalida o convite anterior, inclusive se o resgate concorre.
    perform 1 from syswork.invitations i
      where i.tenant=unidade.tenant and i.branch=unidade.branch and i.role='admin'
      and i.email=unidade.email and i.redeemed_at is null and i.expires_at>now() for update;
    if exists (select 1 from syswork.memberships m where m.tenant=unidade.tenant and m.role='admin')
       or exists (select 1 from syswork.accounts a where a.email=unidade.email) then
      continue;
    end if;
    update syswork.invitations i set expires_at=now()
      where i.tenant=unidade.tenant and i.branch=unidade.branch and i.role='admin'
      and i.email=unidade.email and i.redeemed_at is null and i.expires_at>now();
    segredo := encode(extensions.gen_random_bytes(32), 'hex');
    insert into syswork.invitations(tenant, branch, email, role, token_hash, expires_at)
      values (unidade.tenant, unidade.branch, unidade.email, 'admin',
        encode(sha256(convert_to(segredo,'UTF8')), 'hex'), now() + interval '24 hours')
      returning id into convite;
    insert into syswork.audit(tenant, branch, action, resource, correlation)
      values (unidade.tenant, unidade.branch, 'piloto.convite', convite, gen_random_uuid());
    empresa := unidade.name;
    login := unidade.email;
    link := format('https://syswork.vercel.app/#/convite?token=%s&tenant=%s&branch=%s',
                   segredo, unidade.tenant, unidade.branch);
    return next;
  end loop;
end $$;
revoke all on function syswork.primeiro_acesso() from public, anon, authenticated, service_role, syswork_runtime;
