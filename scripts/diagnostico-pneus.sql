-- Somente leitura. Executar com syswork_runtime e escopo da empresa já definido.
-- Uma linha por indício. Nenhuma estimativa substitui um marco ausente.
with marcos as (
  select m.*,
    count(*) over (partition by tire,life,at) simultaneos,
    rank() over (partition by tire,life order by at desc) ordem
  from tire_movements m
  where type in ('montagem','retirada') or
    (type='rodizio' and (from_position in ('E1','E2'))<>(to_position in ('E1','E2')))
), periodos as (
  select m.*,lag(odometer_km) over w inicio,lag(vehicle) over w anterior,
    lag(to_position) over w origem,lag(simultaneos) over w empates
  from marcos m window w as (partition by tire,life order by at,id)
), totais as (
  select tire,life,sum(km_run) km,coalesce(sum(cost_cents) filter(where submitted_at is null),0) custo
  from tire_movements group by tire,life
), achados as (
  select tire,life,null::uuid evento,'insuficiente' classe,'custo anterior sem evidência de aprovação' motivo
  from fleet_life_totals where unverified
  union all
  select tire,life,id evento,
    case
      when simultaneos>1 or empates>1 or inicio is null or odometer_km is null
        or anterior is null or origem is null then 'insuficiente'
      when vehicle<>anterior or odometer_km<inicio
        or (origem in ('E1','E2'))<>(from_position in ('E1','E2')) then 'divergente'
      when km_run is null then 'recuperavel'
      when km_run<>case when from_position in ('E1','E2') then 0 else odometer_km-inicio end
        then 'divergente' end classe,
    'fechamento do período' motivo
  from periodos where type in ('retirada','rodizio')
  union all
  select t.id,t.life,m.id,
    case
      when m.id is null or m.simultaneos>1 or m.odometer_km is null or v.odometer_km is null
        then 'insuficiente'
      when m.type='retirada' or m.vehicle<>t.vehicle or v.odometer_km<m.odometer_km
        or (m.to_position in ('E1','E2'))<>(t.position in ('E1','E2')) then 'divergente'
      when m.odometer_km<>t.mounted_km then 'recuperavel' end,
    'início do período aberto'
  from tires t left join marcos m on m.tire=t.id and m.life=t.life and m.ordem=1
    left join vehicles v on v.id=t.vehicle where t.status='montado'
  union all
  select t.id,t.life,null,'divergente','estado, vínculo ou vida atual'
  from tires t where
    (t.status<>'montado' and (t.vehicle is not null or t.position is not null or t.mounted_km is not null))
    or t.life is distinct from (select max(l.life) from tire_lives l where l.tire=t.id)
    or exists (select 1 from tire_lives l where l.tire=t.id and
      ((l.ended_at is null)<>(l.life=t.life and t.status<>'descartado') or l.ended_at<l.started_at))
  union all
  select coalesce(l.tire,m.tire),coalesce(l.life,m.life),null,
    case when m.tire is null then 'insuficiente' else 'divergente' end,'vida, km fechado ou custo'
  from tire_lives l full join totais m on m.tire=l.tire and m.life=l.life
  where l.tire is null or m.tire is null or l.km<>coalesce(m.km,0) or l.cost_cents<>m.custo
  union all
  select i.tire,i.life,i.id,'divergente','aferição fora da vida ou vínculo parcial'
  from tire_inspections i left join tire_lives l on l.tire=i.tire and l.life=i.life
  where l.tire is null or i.at<l.started_at or i.at>l.ended_at
    or (i.vehicle is null)<>(i.position is null) or (i.vehicle is null and i.odometer_km is not null)
)
select tire,life,evento,classe,motivo from achados
where classe is not null order by tire,life,classe,motivo,evento;
