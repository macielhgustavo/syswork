create policy open_work on maintenance_orders for select using(op_role(tenant,branch)='almoxarife' and status<>'concluida');
create policy separation on stock_entries for insert with check(op_role(tenant,branch)='almoxarife'
 and author=current_setting('app.actor')::uuid and kind in ('reserve','release')
 and exists(select from maintenance_orders o where o.id=work and o.status<>'concluida'));
create index stock_recent on stock_entries(tenant,branch,at desc,id desc);
create index audit_signals on audit(tenant,branch,actor,action,at desc);
