import type { Filters } from "../../../packages/intelligence/contracts";
import { requireThat } from "./security";
const common = `with p as (select $1::date::timestamptz lo,($2::date+1)::timestamptz hi,$3::uuid target,$4::text category),
 v as materialized (select id,plate,model,brand,axle_layout,active from vehicles,p where ownership='propria' and (target is null or id=target))`;
const scope = (at: string) => at + " >= p.lo and " + at + " < p.hi";
const month = (at: string) => "to_char(" + at + ",'YYYY-MM')";
const direct = `, expenses as (
 select f.vehicle,f.observed stamp,f.cents::numeric fuel,0::numeric work from fuel_logs f,p where state='conciliado' and ${scope("observed")}
 union all select vehicle,finished,0,cost from maintenance_orders,p where status='concluida' and ${scope("finished")})`;
const divide = (n: string, d: string, digits = 3) =>
  "round((" + n + ")::numeric/nullif(" + d + ",0)," + digits + ")";
const report = (definition: string, columns: string, sql: string) => ({
  definition,
  columns: columns.split("|"),
  sql: common + sql,
});
export function queryFor(f: Filters) {
  const group = f.group;
  const axis = {
    plate: "plate",
    model: "concat_ws(' ',brand,model)",
    layout: "axle_layout",
    unit: "'Filial'::text",
  }[group as "plate"];
  const tire = {
    peerModel: "concat_ws(' · ',s.name,'Vida '||l.life,b.name,m.name)",
    peerRetreader: "concat_ws(' · ',s.name,'Vida '||l.life,r.name)",
    model: "b.name||' · '||m.name",
    brand: "b.name",
    size: "s.name",
    life: "l.life::text",
    fire: "t.fire_number",
    retreader: "r.name",
    type: "case when l.life=0 then 'Novo' else 'Recapado' end",
    month: month("l.ended_at"),
  }[group as "model"];
  const byTire = ["tires", "cpk"].includes(f.report);
  requireThat(
    !group || (byTire ? !!tire : f.report === "fleet" && !!axis),
    422,
    "Agrupamento incompatível.",
  );
  requireThat(
    !f.vehicle || !(byTire || f.report === "stock"),
    422,
    "Filtro de veículo indisponível.",
  );
  requireThat(
    !f.category || f.report === "maintenance",
    422,
    "Categoria exclusiva de manutenção.",
  );
  switch (f.report) {
    case "fleet":
      return report(
        "Frota ativa hoje sem bloqueio de OS / ativos. Km entre leituras oficiais dentro do período. Custo direto por km somente para veículos com distância positiva e despesa registrada entre essas leituras (combustível conciliado e OS concluídas). Não inclui pneus. Consumo ponderado de ciclos completos. Corretivas por 10 mil km no mesmo intervalo de leituras.",
        "Grupo|Ativos|Disponíveis|Disp. %|Com km|Km medidos|Com custo|R$/km direto|km/l|Corretivas/10 mil km|Ciclos",
        direct +
          `,
 km as materialized (select vehicle,min(at) a,max(at) z,max(km)-min(km) distance from effective_readings,p where ${scope("at")} group by vehicle having max(at)>min(at) and max(km)>min(km)),
 cost as materialized (select e.vehicle,sum(fuel+work) amount from expenses e join km k using(vehicle) where stamp between a and z group by e.vehicle),
 failures as materialized (select o.vehicle,count(*) n from maintenance_orders o join km k using(vehicle) where plan is null and o.at between a and z group by o.vehicle),
 offroad as (select distinct vehicle from maintenance_orders where status<>'concluida' and (severity='critica' or status<>'aberta')),
 fuel as (select vehicle,sum(volume) ml,sum(distance) run,count(*) cycles from bi_fuel,p where first_at>=lo and observed<hi group by vehicle)
 select ${axis || "plate"} label,count(*)::int active,count(*) filter(where x.vehicle is null)::int available,
 round(100.0*count(*) filter(where x.vehicle is null)/count(*),1) pct,count(k.distance) measured,sum(k.distance) km,count(c.amount) covered,
 round(sum(c.amount)/100/nullif(sum(k.distance) filter(where c.amount is not null),0),4) rate,round(sum(run)*1000/nullif(sum(ml),0),3) consumption,
 round(sum(coalesce(h.n,0))*10000.0/nullif(sum(k.distance),0),2) failures,sum(coalesce(cycles,0)) cycles
 from v left join km k on k.vehicle=v.id left join cost c on c.vehicle=v.id left join failures h on h.vehicle=v.id left join offroad x on x.vehicle=v.id left join fuel on fuel.vehicle=v.id
 where v.active group by 1 order by 8 nulls last,1`,
      );
    case "costs":
      return report(
        "Mês do abastecimento conciliado e da conclusão da OS. Inclui peças na ordem uma vez. Sem compras ou rateio de pneus. Ausência de mês indica ausência de lançamentos.",
        "Mês|Combustível R$|Manutenção R$|Total R$|Lançamentos",
        direct +
          ` select ${month("stamp")} label,round(sum(fuel)/100,2) fuel,round(sum(work)/100,2) work,round(sum(fuel+work)/100,2) total,count(*) n from expenses join v on v.id=vehicle group by 1 order by 1`,
      );
    case "fuel":
      return report(
        "Ciclos entre cheios conciliados inteiramente no período, incluindo parciais após o início. Empates e pendências interrompem a série. Desvio contra até 5 ciclos anteriores do veículo (mínimo 3), sem ajuste de carga ou rota.",
        "Placa|Fim do ciclo|Km|Litros|Gasto R$|km/l|R$/km|Desvio %",
        ` select plate, to_char(observed,'YYYY-MM-DD HH24:MI') stamp,distance,volume/1000 liters,amount/100 cost,round(distance*1000.0/volume,3) consumption,round(amount/100/distance,4) rate,case when samples>=3 then round(100*(distance*past_ml/(volume*past_km)-1),1) end delta from bi_fuel f join v on v.id=f.vehicle,p where first_at>=lo and observed<hi order by observed desc,f.id`,
      );
    case "suppliers":
      return report(
        "Comprovantes conciliados por nome declarado de fornecedor. Preço ponderado por litro, sem normalização fiscal ou nota de qualidade.",
        "Fornecedor|Notas|Litros|Total R$|R$/l",
        ` select lower(trim(supplier)) label,count(*) n,sum(ml)::numeric/1000 liters,sum(cents)::numeric/100 cost,round(sum(cents)*10.0/sum(ml),3) unit from fuel_logs f join v on v.id=f.vehicle,p where state='conciliado' and ${scope("observed")} group by 1 order by 5,1`,
      );
    case "maintenance":
      return report(
        "Coorte por data de abertura. Corretivas sem plano. Horas médias entre entrada e conclusão apenas com duas marcas válidas. Valores de OS concluídas.",
        "Placa|Tipo|Abertas no período|Concluídas|Em atraso hoje|Com duração|Média h|Total R$",
        `, orders as (select o.*,case when plan is null then 'corretiva' else 'preventiva' end kind,extract(epoch from finished-entered)/3600 duration from maintenance_orders o,p where ${scope("at")})
 select v.plate,kind,count(*) n,count(finished) completed,count(*) filter(where status<>'concluida' and scheduled<current_date) late,count(duration) filter(where duration>=0) sample,round(avg(duration) filter(where duration>=0),2) hours,sum(cost) filter(where finished is not null)/100 amount from orders o join v on v.id=o.vehicle,p where category is null or category=kind group by 1,2 order by 5 desc,1,2`,
      );
    case "checks":
      return report(
        "Inspeções por data observada e maior severidade registrada. Cobertura apenas de checklists enviados. Não inclui viagens sem resposta.",
        "Placa|Inspeções|Não conformes|Críticas|Sem revisão|Taxa %",
        ` select v.plate,count(*) n,count(*) filter(where severity<>'ok') failures,count(*) filter(where severity='critica') critical,count(*) filter(where decision is null) pending,round(100.0*count(*) filter(where severity<>'ok')/count(*),1) pct from fleet_checks c join fleet_shifts s on s.id=c.shift join v on v.id=s.vehicle,p where ${scope("observed")} group by 1 order by 4 desc,1`,
      );
    case "stock":
      return report(
        "Disponível agora por depósito, descontadas reservas. Pedidos aprovados emitidos no período e respectivo recebimento até hoje. Valor contratado, sem somar ao custo operacional.",
        "Material|Depósito|Disponível|Mínimo|Pedido|Recebido|Contratado R$",
        `, balances as (select item,depot,sum(qty-held) available from stock_entries group by item,depot),orders as (select item,depot,sum(qty) ordered,sum(received) received,sum(qty::numeric*cents)/100 amount from purchases,p where approved and ${scope("at")} group by item,depot)
 select m.name item,d.name depot,coalesce(b.available,0) balance,m.minimum,coalesce(o.ordered,0) ordered,coalesce(o.received,0) received,o.amount from materials m cross join depots d left join balances b on b.item=m.id and b.depot=d.id left join orders o on o.item=m.id and o.depot=d.id order by 1,2`,
      );
    case "tires":
    case "cpk":
      return report(
        "Vidas encerradas no período. CPK = soma dos custos aprovados em reais / km comprovados das vidas elegíveis. Exige aquisição ou recapagem aprovada e nenhuma pendência. Revisado após decisões tardias. Compare a mesma medida, vida e aplicação. Diferenças de custo não comprovam superioridade.",
        "Grupo|Encerradas|Elegíveis|Km elegíveis|Km/vida|Custo R$|R$/vida|CPK R$/km|Última decisão",
        `, cohort as (select ${tire || (f.report === "tires" ? "b.name||' · '||m.name" : month("l.ended_at"))} label,case when l.eligible then l.km end run,case when l.eligible then l.approved end amount,l.decided from bi_lives l join tires t on t.id=l.tire join tire_models m on m.id=t.model join tire_brands b on b.id=m.brand join tire_sizes s on s.id=t.size left join retreaders r on r.id=l.retreader,p where ${scope("l.ended_at")} ${group === "retreader" || group === "peerRetreader" ? "and l.life>0 and r.id is not null" : ""})
 select label,count(*) n,count(run) eligible,sum(run) km,round(avg(run),1) mean,round(sum(amount)/100,2) total,round(avg(amount)/100,2) unit,${divide("sum(amount)/100", "sum(run)", 5)} cpk,to_char(max(decided),'YYYY-MM-DD') decided from cohort group by label order by ${group === "month" || group === "peerModel" || group === "peerRetreader" || (!group && f.report === "cpk") ? "1" : "8 nulls last,1"}`,
      );
    case "allocation":
      return report(
        "Por vida encerrada no período, custo aprovado distribuído pelos km dos intervalos confirmados em cada veículo. Maiores restos em centavos, sem usar a montagem atual. O período filtra o encerramento da vida e não o desembolso.",
        "Placa|Fogo|Vida|Início|Fim|Km|Rateio R$|CPK R$/km",
        ` select v.plate,t.fire_number,l.life,to_char(first_at,'YYYY-MM-DD') start_date,to_char(l.at,'YYYY-MM-DD') end_date,km_run,allocated/100 amount,round(allocated/100/km_run,5) rate from bi_allocation l join v on v.id=l.vehicle join tires t on t.id=l.tire,p where ${scope("ended_at")} order by l.ended_at desc,l.id`,
      );
    case "attribution":
      return report(
        "Por vida encerrada no período, custo aprovado e km comprovados distribuídos entre as posições ocupadas em cada segmento confirmado. Usa a diferença de hodômetro quando todas as marcas de rodízio em solo são válidas e monotônicas; sem essas marcas, distribui por tempo de permanência na posição (ou partes iguais quando todas as durações são zero). Maiores restos em km e centavos conservam os totais do segmento e da vida. O período filtra o encerramento da vida.",
        "Placa|Fogo|Vida|Posição|Início|Fim|Km|Rateio R$|CPK R$/km|Fonte",
        ` select v.plate,t.fire_number,a.life,a.position,to_char(a.start_at,'YYYY-MM-DD HH24:MI') start_date,to_char(a.end_at,'YYYY-MM-DD HH24:MI') end_date,a.km,a.allocated::numeric/100 amount,round(a.allocated::numeric/100/nullif(a.km,0),5) rate,a.source from bi_position_allocations a join v on v.id=a.vehicle join tires t on t.id=a.tire join bi_lives l on l.tire=a.tire and l.life=a.life,p where ${scope("l.ended_at")} order by l.ended_at desc,a.seg,a.seq`,
      );
    case "readings":
      return report(
        "Aferições por veículo, eixo e posição. Variação de sulco mínimo e queda líquida de pressão entre leituras sucessivas da mesma vida sem movimentação no intervalo. Valores negativos indicam aumento. Não comprova vazamento.",
        "Placa|Eixo|Posição|Fogo|Data|Sulco mm|Perda mm|PSI|PSI/dia|Amplitude mm",
        `, r as (select i.*,coalesce(observed_at,at) stamp,least(groove_ext,groove_center,groove_int) depth,greatest(groove_ext,groove_center,groove_int) high from tire_inspections i join v on v.id=i.vehicle,p where ${scope("coalesce(observed_at,at)")}),
 pairs as (select *,lag(stamp) over w prev,lag(pressure_psi) over w psi,lag(depth) over w prior_depth from r window w as (partition by tire,life,vehicle,position order by stamp,id)),
 points as (select *,prev<stamp and not exists(select 1 from tire_movements m where m.tire=i.tire and m.at between i.prev and i.stamp) valid from pairs i)
 select v.plate,case when i.position like 'E%' then 'Reserva' else left(i.position,1) end axle,i.position,t.fire_number,to_char(stamp,'YYYY-MM-DD HH24:MI') observed,depth/10.0 depth,case when valid then (prior_depth-depth)/10.0 end change,i.pressure_psi,case when valid and stamp-prev>=interval '1 day' then round((psi-pressure_psi)*86400.0/extract(epoch from stamp-prev),2) end loss,(high-depth)/10.0 spread from points i join v on v.id=i.vehicle join tires t on t.id=i.tire order by stamp desc,i.id`,
      );
  }
}
