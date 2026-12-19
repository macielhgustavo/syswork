-- Atribuição do custo e dos km comprovados de cada vida às posições ocupadas.
-- Onde todas as marcas de hodômetro do segmento são válidas, o km de cada posição
-- é a diferença de hodômetro. Sem marca válida na rotação em solo, o km do
-- segmento é proporcional ao tempo em cada posição (ou igual entre posições se
-- todas as durações forem zero). Centavos em maiores restos, conservando o total
-- do segmento e da vida.
create view bi_position_allocations with (security_invoker=true) as
with bounds as (
 select tire,life,vehicle,at,id,km_run,odometer_km,from_position,
  count(*) over(partition by tire,life,at) ties,
  lag(type) over w prior_type,
  lag(vehicle) over w prev_vehicle,
  lag(odometer_km) over w prev_km,
  lag(to_position) over w origin,
  lag(at) over w first_at,
  lag(id) over w first_id
 from tire_movements
 where type in ('montagem','retirada')
    or (type='rodizio' and (from_position in ('E1','E2'))<>(to_position in ('E1','E2')))
 window w as (partition by tire,life order by at,id)
),
segments as (
 select tire,life,vehicle,id end_id,at end_at,from_position end_position,origin position,
  first_id start_id,first_at start_at,km_run,prev_km start_km,odometer_km end_km
 from bounds
 where km_run>0 and ties=1 and prior_type in ('montagem','rodizio') and vehicle=prev_vehicle
  and origin not in ('E1','E2') and from_position not in ('E1','E2')
  and odometer_km-prev_km=km_run and first_at<at
),
internal as (
 select s.tire,s.life,s.end_id seg,m.id,m.at,m.odometer_km,m.to_position,
  row_number() over(partition by s.end_id order by m.at,m.id) rn
 from segments s join tire_movements m
  on m.tire=s.tire and m.life=s.life and m.vehicle=s.vehicle
  and m.type='rodizio'
  and m.from_position not in ('E1','E2') and m.to_position not in ('E1','E2')
  and (m.at,m.id)>(s.start_at,s.start_id) and (m.at,m.id)<(s.end_at,s.end_id)
),
marks as (
 select tire,life,end_id seg,0 ord,start_at at,start_id event_id,position,start_km km
 from segments
 union all
 select tire,life,seg,rn,at,id,to_position,odometer_km from internal
 union all
 select tire,life,end_id,
  (select count(*) from internal i where i.seg=end_id)+1,
  end_at,end_id,null::text,end_km
 from segments
),
sequenced as (
 select m.*,
  lead(m.at) over(partition by m.seg order by m.ord) next_at,
  lead(m.km) over(partition by m.seg order by m.ord) next_km,
  lead(m.ord) over(partition by m.seg order by m.ord) next_ord
 from marks m
),
checked as (
 select s.*,
  bool_and(s.km is not null and (s.next_km is null or s.next_km>=s.km))
   over(partition by s.seg) odometer_ok
 from sequenced s
),
intervals as (
 select c.tire,c.life,sg.vehicle,c.seg,c.ord+1 seq,c.position,c.at start_at,c.next_at end_at,
  c.km start_km,c.next_km end_km,
  greatest(extract(epoch from (c.next_at-c.at)),0)::numeric duration,
  c.odometer_ok,
  case when c.odometer_ok then c.next_km-c.km end raw_km
 from checked c
 join segments sg on sg.end_id=c.seg
 where c.next_ord is not null
),
prepared as (
 select i.*,
  case when i.odometer_ok then i.raw_km::numeric
       when sum(i.duration) over(partition by i.seg)>0 then i.duration
       else 1::numeric end weight
 from intervals i
),
weighted as (
 select p.*,sum(p.weight) over(partition by p.seg) total_weight,
  case when p.odometer_ok then 'Hodômetro' else 'Tempo' end source
 from prepared p
),
kmshares as (
 select w.*,sg.km_run,
  floor(sg.km_run*w.weight/w.total_weight) base_km,
  (sg.km_run*w.weight)-floor(sg.km_run*w.weight/w.total_weight)*w.total_weight remainder_km
 from weighted w join segments sg on sg.end_id=w.seg
),
kmalloc as (
 select k.*,
  k.base_km+case when row_number() over(partition by k.seg order by k.remainder_km desc,k.seq)
   <=k.km_run-sum(k.base_km) over(partition by k.seg) then 1 else 0 end allocated_km
 from kmshares k
),
costs as (
 select tire,life,id seg,allocated from bi_allocation
),
centshares as (
 select k.*,c.allocated total_cents,
  floor(c.allocated*k.allocated_km/k.km_run) base_cents,
  (c.allocated*k.allocated_km)-floor(c.allocated*k.allocated_km/k.km_run)*k.km_run remainder_cents
 from kmalloc k join costs c on c.tire=k.tire and c.life=k.life and c.seg=k.seg
 where k.allocated_km>0
),
centsalloc as (
 select cs.*,
  cs.base_cents+case when row_number() over(partition by cs.seg order by cs.remainder_cents desc,cs.seq)
   <=cs.total_cents-sum(cs.base_cents) over(partition by cs.seg) then 1 else 0 end allocated_cents
 from centshares cs
)
select tire,life,vehicle,seg,seq,position,start_at,end_at,
 allocated_km::int km,allocated_cents::int allocated,source
from centsalloc;
grant select on bi_position_allocations to syswork_runtime;
