-- O catálogo global continua compartilhado entre empresas, mas deixa de aceitar
-- escrita direta pela role de runtime. A curadoria interna publica por função
-- security definer que exige sessão interna válida e mantém o schema da migração.
revoke insert on tire_brands,tire_models,tire_sizes,retreaders from syswork_runtime;
revoke insert on tire_brands,tire_models,tire_sizes,retreaders from public;

create function publish_catalog_entry(
  p_kind text,
  p_name text,
  p_brand uuid default null,
  p_id uuid default null
) returns uuid language plpgsql security definer set search_path from current as $$
declare
  v_id uuid;
begin
  if not internal_session() then
    raise exception 'Acesso interno necessário.' using errcode='42501';
  end if;
  if p_kind='brands' then
    insert into tire_brands(id,name) values(coalesce(p_id,gen_random_uuid()),p_name) returning id into v_id;
  elsif p_kind='models' then
    if p_brand is null then
      raise exception 'Informe a marca.' using errcode='22023';
    end if;
    insert into tire_models(id,name,brand) values(coalesce(p_id,gen_random_uuid()),p_name,p_brand) returning id into v_id;
  elsif p_kind='sizes' then
    insert into tire_sizes(id,name) values(coalesce(p_id,gen_random_uuid()),p_name) returning id into v_id;
  elsif p_kind='retreaders' then
    insert into retreaders(id,name) values(coalesce(p_id,gen_random_uuid()),p_name) returning id into v_id;
  else
    raise exception 'Categoria de catálogo inválida.' using errcode='22023';
  end if;
  return v_id;
end $$;

revoke all on function publish_catalog_entry(text,text,uuid,uuid) from public;
grant execute on function publish_catalog_entry(text,text,uuid,uuid) to syswork_runtime;
