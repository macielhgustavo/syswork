-- A 020 removeu a restrição única de decisão por movimento para permitir nova
-- decisão após estorno. Restaura a busca indexada usada pela view
-- tire_cost_current e pela trilha de custos, sem impedir decisões sucessivas.
create index tire_cost_decisions_movement_idx
  on tire_cost_decisions(tenant,branch,movement);
