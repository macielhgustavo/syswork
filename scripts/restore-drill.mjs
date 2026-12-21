import pg from "pg";
import { execFileSync } from "node:child_process";
import { randomUUID, randomBytes, createHash, createCipheriv, createDecipheriv } from "node:crypto";
import { mkdtempSync, openSync, closeSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { Secret, TOTP } from "otpauth";
process.loadEnvFile(".env");
if (process.env.APP_MODE !== "demo")
  throw Error("Ensaio exclusivo para o Compose demonstrativo.");
const u = new URL(process.env.DATABASE_ADMIN_URL);
if (u.hostname !== "127.0.0.1" || u.pathname !== "/syswork")
  throw Error("Use o Compose local.");
const suffix = randomUUID().replaceAll("-", ""),
  src = "sw_drill_src_" + suffix,
  dst = "sw_drill_dst_" + suffix,
  dir = mkdtempSync(path.join(tmpdir(), "syswork-drill-")),
  file = path.join(dir, "private.dump");
// No laboratório sem Compose, derive também o destino das ferramentas da URL validada.
const pgTool = (args, options = {}) =>
  process.env.SYSWORK_NATIVE_PG === "1"
    ? execFileSync(args[0], ["-h", u.hostname, "-p", u.port || "5432", ...args.slice(1)], {
        ...options,
        env: { PATH: process.env.PATH, PGPASSWORD: decodeURIComponent(u.password) },
      })
    : execFileSync("docker", ["compose", "exec", "-T", "db", ...args], options);
const owner = new pg.Client({ connectionString: u.href });
await owner.connect();
const created = [];
const connect = async (name) => {
  const address = new URL(u);
  address.pathname = "/" + name;
  const conn = new pg.Client({ connectionString: address.href });
  await conn.connect();
  return conn;
};
async function fingerprint(db) {
  const out = {};
  for (const table of [
    "demo_requests",
    "retention_class_definitions","retention_policies","retention_policy_items","retention_holds","retention_runs","retention_run_items",
    "platform_users","platform_codes","platform_sessions","platform_plans","subscriptions","platform_events","support_grants","recovery_keys","fleet_usage","catalog_requests",
    "organizations",
    "branches",
    "accounts",
    "account_mfa",
    "account_passkeys",
    "passkey_challenges",
    "memberships",
    "sessions",
    "invitations",
    "login_limits",
    "customers",
    "contacts",
    "fleets",
    "policies",
    "service_prices",
    "counters",
    "excel_configuration",
    "excel_mock",
    "vehicles",
    "services",
    "orders",
    "items",
    "events",
    "payments",
    "attachments",
    "revisions",
    "receipts",
    "outbox",
    "audit",
    "tire_brands",
    "tire_models",
    "tire_sizes",
    "retreaders",
    "tires",
    "tire_lives",
    "tire_movements",
    "tire_cost_decisions",
    "tire_cost_reversals",
    "fleet_adjustments",
    "fleet_adjustment_reviews",
    "operation_pulse",
    "fleet_cpk_history",
    "fleet_conflicts",
    "fleet_drivers","fleet_shifts","check_templates","fleet_checks",
    "maintenance_services","maintenance_plans","maintenance_orders",
    "bi_routes","bi_jobs","fuel_reversals","stock_reversals","bi_inbox","bi_rules",
    "fuel_logs","materials","depots","vendors","purchases","stock_entries",
    "tire_inspections",
    "odometer_readings",
    "benchmark_consents",
    "schema_versions",
  ]) {
    const key =
      table === "bi_rules" ? "tenant,branch,actor" : table === "account_mfa" ? "actor" : table === "account_passkeys" ? "credential_id" : table === "sessions"
        ? "token"
        : table === "login_limits"
          ? "key"
          : ["policies", "counters", "excel_configuration"].includes(table)
            ? "tenant,branch"
            : table === "excel_mock"
              ? "tenant,branch,external_id"
              : table === "schema_versions"
                ? "name"
                : table === "retention_class_definitions"
                  ? "data_class"
                  : table === "retention_policy_items"
                    ? "policy,data_class"
                    : table === "retention_run_items"
                      ? "run_id,data_class"
                      : table === "receipts"
                        ? "tenant,branch,actor,id"
                        : table === "tire_lives"
                          ? "tenant,tire,life"
                          : "id";
    const rows = (
      await db.query(
        "select row_to_json(t)::text record from (select * from " +
          table +
          " order by " +
          key +
          ") t",
      )
    ).rows;
    const digest = createHash("sha256");
    for (const row of rows) digest.update(row.record + "\n");
    out[table] = { rows: rows.length, sha256: digest.digest("hex") };
  }
  const tables = await db.query("select tablename from pg_tables where schemaname=current_schema()");
  for (const { tablename } of tables.rows)
    if (!Object.hasOwn(out, tablename)) throw Error("Tabela sem reconciliação: " + tablename);
  return out;
}
try {
  // Os dados adicionais do ensaio só entram na cópia isolada.
  for (const n of [src, dst]) {
    await owner.query("create database " + n);
    created.push(n);
  }
  const first = openSync(file, "wx", 0o600);
  try {
    pgTool(["pg_dump", "-U", "syswork_owner", "-Fc", "syswork"], {
      stdio: ["ignore", first, "inherit"],
    });
  } finally {
    closeSync(first);
  }
  function restore(name) {
    const input = openSync(file, "r");
    try {
      pgTool(
        [
          "pg_restore",
          "--exit-on-error",
          "--single-transaction",
          "-U",
          "syswork_owner",
          "-d",
          name,
        ],
        { stdio: [input, "ignore", "inherit"] },
      );
    } finally {
      closeSync(input);
    }
  }
  restore(src);
  const source = await connect(src);
  let original, sample;
  // A one-time synthetic recovery key never enters the dump or logs. Check
  // a real authenticated-encryption envelope and consumed-code state.
  const mfaActor=randomUUID(),mfaVersion=randomUUID(),mfaKey=randomBytes(32),
    mfaSecret=new Secret({size:20}).base32,mfaIv=randomBytes(12),
    mfaAad=Buffer.from("syswork:mfa:v1:"+mfaActor+":"+mfaVersion),
    mfaStep=Math.floor(Date.now()/30000),
    mfaCodes=Array.from({length:8},()=>createHash("sha256").update(randomBytes(16)).digest("hex"));
  const cipher=createCipheriv("aes-256-gcm",mfaKey,mfaIv);
  cipher.setAAD(mfaAad);
  const mfaBody=Buffer.concat([cipher.update(mfaSecret,"utf8"),cipher.final()]);
  const mfaBox=["v1",mfaIv.toString("base64url"),cipher.getAuthTag().toString("base64url"),mfaBody.toString("base64url")].join(".");
  try {
    const o = (
      await source.query(
        "select tenant,branch,id,assignee from orders where assignee is not null limit 1",
      )
    ).rows[0];
    if (!o) throw Error("Execute o seed demonstrativo.");
    const bytes = await sharp({
      create: { width: 8, height: 8, channels: 3, background: "#5787a0" },
    })
      .jpeg()
      .toBuffer();
    await source.query(
      "insert into attachments(tenant,branch,order_id,actor,digest,bytes) values($1,$2,$3,$4,$5,$6)",
      [
        o.tenant,
        o.branch,
        o.id,
        o.assignee,
        createHash("sha256").update(bytes).digest("hex"),
        bytes,
      ],
    );
    // Uma demo migrada pode ainda não ter decisões e conflitos na F1.2.
    sample = (await source.query(
      `select t.tenant,t.branch,t.id tire,t.life,l.approved,l.km,m.actor,v.id vehicle
       from tires t join fleet_life_totals l on l.tire=t.id and l.life=t.life
       join memberships m on m.tenant=t.tenant and m.branch=t.branch
       join vehicles v on v.tenant=t.tenant and v.branch=t.branch
       where t.status='estoque' and m.active and m.role='gestor_frota'
         and v.ownership='propria' and v.odometer_km>0 limit 1`,
    )).rows[0];
    if (!sample) throw Error("Execute o seed da transportadora para ensaiar a F1.2.");
    const { tenant, branch, tire, life, actor, vehicle } = sample;
    await source.query(
      `with movement as (
         insert into tire_movements(tenant,branch,tire,life,actor,type,cost_cents)
         values($1,$2,$3,$4,$5,'conserto',1400) returning *
       ), decision as (
         insert into tire_cost_decisions(tenant,branch,movement,actor,decision,note,at)
         select tenant,branch,id,actor,'aprovado','Ensaio sintético',now()-interval '2 months' from movement returning *
       ), proposal as (
         insert into fleet_adjustments(tenant,branch,actor,decision,original,proposed,reason,impact)
         select tenant,branch,actor,id,1400,1500,'Correção do ensaio',
           jsonb_build_object('synthetic',true,'origin',period,'period',fleet_month(tenant,branch,now()),
             'effects',jsonb_build_array(jsonb_build_object('tire',$3::uuid,'life',$4::smallint,
               'distance',$6::int,'nextKm',$6::int,'cost',$7::int+1400,'nextCost',$7::int+1500)))
         from decision returning *
       )
       insert into fleet_adjustment_reviews(tenant,branch,actor,adjustment,target,accepted,reason)
       select p.tenant,p.branch,m.actor,p.id,p.target,true,'Conferência sintética' from proposal p
       join memberships m on m.tenant=p.tenant and m.branch=p.branch
       where m.role='financeiro' and m.active and m.actor<>p.actor limit 1`,
      [tenant, branch, tire, life, actor,sample.km,sample.approved],
    );
    await source.query(
      `with movement as (
         insert into tire_movements(tenant,branch,tire,life,actor,type,cost_cents)
         values($1,$2,$3,$4,$5,'conserto',700) returning *
       ), decision as (
         insert into tire_cost_decisions(tenant,branch,movement,actor,decision,note)
         select tenant,branch,id,actor,'aprovado','Ensaio de estorno' from movement returning *
       ), reversal as (
         insert into tire_cost_reversals(tenant,branch,movement,decision,actor,reason)
         select tenant,branch,movement,id,actor,'Estorno do ensaio sintético' from decision returning id
       )
       select count(*) from reversal`,
      [tenant, branch, tire, life, actor],
    );
    await source.query(
      `insert into fleet_conflicts(tenant,branch,actor,reading,issue)
       values($1,$2,$3,$4,'KM regressivo no ensaio sintético')`,
      [tenant, branch, actor, {
        mutationId: randomUUID(), target: vehicle, kind: "km",
        km: 0, observedAt: new Date().toISOString(),
      }],
    );
    // Exercita dados de todas as tabelas operacionais no banco descartável.
    await source.query(`with person as (
      insert into fleet_drivers(tenant,branch,name,license,suffix,fingerprint,category,expires,availability)
      values($1,$2,'Ensaio',$5,'0000',gen_random_uuid()::text,'E',current_date+30,'disponivel') returning id
    ), trip as (
      insert into fleet_shifts(tenant,branch,driver,driver_name,vehicle,plate,ended)
      select $1,$2,id,'Ensaio',$3,'TST0A00',clock_timestamp()+interval '1 second' from person returning id
    ), model as (
      insert into check_templates(tenant,branch,series,version,name,phase,questions)
      values($1,$2,gen_random_uuid(),1,'Ensaio','pre','[{"type":"sim","label":"Teste","severity":"critica"}]') returning id,series
    ), inspection as (
      insert into fleet_checks(tenant,branch,shift,template,series,operator,observed,answers,issue,severity,photo)
      select $1,$2,t.id,m.id,m.series,$4,clock_timestamp(),'[false]','Ensaio','critica',$5 from trip t cross join model m returning id
    ), service as (
      insert into maintenance_services(tenant,branch,name) values($1,$2,gen_random_uuid()::text) returning id
    ), plan as (
      insert into maintenance_plans(tenant,branch,vehicle,service,interval_days,due_date)
      select $1,$2,$3,id,10,current_date+10 from service returning id
    )
    insert into maintenance_orders(tenant,branch,vehicle,plate,title,severity,inspection,scheduled,lines,cost)
    select $1,$2,$3,'TST0A00','Ensaio','critica',id,current_date,'[{"name":"Teste","qty":2,"cents":50,"type":"peca"}]',100 from inspection`,
    [tenant,branch,vehicle,actor,bytes]);
    await source.query(`with material as (
      insert into materials(tenant,branch,author,name,category,minimum)
      values ($1,$2,$4,'Ensaio de saldo','peca',2) returning id
    ), depot as (
      insert into depots(tenant,branch,author,name) values($1,$2,$4,'Ensaio') returning id
    ), vendor as (
      insert into vendors(tenant,branch,author,name) values($1,$2,$4,'Ensaio') returning id
    ), purchase as (
      insert into purchases(tenant,branch,author,item,depot,vendor,qty,cents,approved,received)
      select $1,$2,$4,m.id,d.id,v.id,4,600,true,2 from material m cross join depot d cross join vendor v
      returning id,item,depot,received,cents
    ), refill as (
      insert into fuel_logs(tenant,branch,author,shift,vehicle,plate,observed,km,ml,cents,supplier,receipt,full_tank,photo)
      select $1,$2,$4,id,$3,plate,at,100,40000,25000,'Ensaio','A',true,$5 from fleet_shifts
      where vehicle=$3 and tenant=$1 and branch=$2 order by at desc limit 1
    )
    insert into stock_entries(tenant,branch,author,item,depot,purchase,kind,qty,held,cents)
    select $1,$2,$4,item,depot,id,'receive',received,0,cents from purchase`,
    [tenant,branch,vehicle,actor,bytes]);
    // Apenas no clone descartável. A identidade interna permanece bloqueada.
    await source.query(`with staff as (
      insert into platform_users(email,password,active) values('restore@test.example','disabled',false) returning id
    ), tier as (
      insert into platform_plans(name,version,capacity,trial_days,intelligence)
      values('Restauração',1,1000000,7,true) returning id
    ), sub as (
      insert into subscriptions(tenant,plan,status) select $1,id,'ativa' from tier returning id
    ) insert into platform_events(id,owner_id,tenant,kind,detail,fingerprint,result)
      select gen_random_uuid(),staff.id,$1,'restore','{}','fixture',jsonb_build_object('contract',sub.id) from staff,sub`,[tenant]);
    await source.query(`insert into demo_requests(fingerprint,contact,company,email,fleet,subject,consent_version)
      values ($1,'Teste','Empresa sintética','restore@example.invalid','11–50','Demonstração','site-1')`, [suffix]);
    await source.query(`insert into retention_holds(tenant,data_class,reason,created_by)
      select $1,'sessions','Bloqueio sintético do ensaio de restauração',id
      from platform_users where email='restore@test.example'`, [tenant]);
    const retentionRun = (
      await source.query(
        `insert into retention_runs(mode,policy,policy_version,policy_state,actor)
         select 'simulacao',p.id,p.version,'rascunho',u.id
         from (select id,version from retention_policies order by version limit 1) p,
              (select id from platform_users where email='restore@test.example') u
         returning id`,
      )
    ).rows[0].id;
    await source.query(
      `insert into retention_run_items(run_id,data_class,action,retention_days,candidates,affected,held,status,detail)
       values($1,'leads','anonimizar',90,0,0,0,'simulada','{}'::jsonb)`,
      [retentionRun],
    );
    await source.query(
      "update retention_runs set state='concluida',finished_at=clock_timestamp() where id=$1",
      [retentionRun],
    );
    await source.query("select record_operation('worker',true)");
    // Fixture is deliberately disabled, has no memberships, and cannot log in.
    await source.query("insert into accounts(id,email,name,password,active) values($1,$2,'Teste MFA restore','disabled',false)",
      [mfaActor,"restore-mfa-"+suffix+"@example.invalid"]);
    await source.query("insert into account_mfa(actor,version,secret_box,enabled_at,last_step,recovery_digests) values($1,$2,$3,clock_timestamp(),$4,$5)",
      [mfaActor,mfaVersion,mfaBox,mfaStep,mfaCodes.slice(1)]);
    const credential= randomBytes(32).toString("base64url");
    await source.query("insert into account_passkeys(credential_id,actor,public_key,counter,label) values($1,$2,$3,7,'Synthetic restore')",
      [credential,mfaActor,randomBytes(64)]);
    await source.query("insert into passkey_challenges(id,actor,purpose,challenge,origin,rp_id,label,password_version,expires_at) values(gen_random_uuid(),$1,'login',$2,'https://restore.example.invalid','restore.example.invalid','login',$3,now()-interval '1 minute')",
      [mfaActor,randomBytes(32).toString("base64url"),createHash("sha256").update("disabled").digest("hex")]);
    original = await fingerprint(source);
  } finally {
    await source.end();
  }
  const fd = openSync(file, "w", 0o600);
  try {
    pgTool(["pg_dump", "-U", "syswork_owner", "-Fc", src], {
      stdio: ["ignore", fd, "inherit"],
    });
  } finally {
    closeSync(fd);
  }
  const began = Date.now();
  restore(dst);
  const restored = await connect(dst);
  try {
    const actual = await fingerprint(restored);
    if (JSON.stringify(original) !== JSON.stringify(actual))
      throw Error("Reconciliação divergente.");
    const roles = await restored.query(`
      select has_table_privilege('syswork_identity','sessions','INSERT')
        and not has_table_privilege('syswork_runtime','sessions','INSERT')
        and not has_column_privilege('syswork_runtime','sessions','token','SELECT')
        and not has_table_privilege('syswork_identity','tires','SELECT')
        and not has_function_privilege('syswork_runtime','web_login_record(text)','EXECUTE')
        and has_function_privilege('syswork_identity','web_login_record(text)','EXECUTE')
        and not exists(select from pg_roles where rolname in ('syswork_identity','syswork_runtime')
          and (rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication)) ok`);
    if (!roles.rows[0].ok) throw Error("Separação de papéis divergente após restauração.");
    await restored.query("begin");
    try {
      await restored.query("set local role syswork_runtime");
      await restored.query("select set_config('app.tenant',$1,true),set_config('app.branch',$2,true),set_config('app.actor',$3,true)",
        [sample.tenant,sample.branch,sample.actor]);
      const scope = await restored.query(`select
        exists(select from tires where id=$1) and
        not exists(select from tires where tenant<>$2 or branch<>$3) and
        not exists(select from retention_holds) ok`,[sample.tire,sample.tenant,sample.branch]);
      if (!scope.rows[0].ok) throw Error("Isolamento divergente após restauração.");
    } finally {
      await restored.query("rollback");
    }
    const factor=(await restored.query("select version,secret_box,last_step,recovery_digests from account_mfa where actor=$1",[mfaActor])).rows[0];
    if(!factor||factor.version!==mfaVersion||Number(factor.last_step)!==mfaStep||
       factor.recovery_digests.length!==7||factor.recovery_digests.includes(mfaCodes[0]))
      throw Error("Estado MFA divergente após a restauração.");
    const [format,iv,tag,encrypted]=factor.secret_box.split(".");
    if(format!=="v1")throw Error("Envelope MFA incompatível.");
    const decipher=createDecipheriv("aes-256-gcm",mfaKey,Buffer.from(iv,"base64url"));
    decipher.setAAD(mfaAad);decipher.setAuthTag(Buffer.from(tag,"base64url"));
    const clear=Buffer.concat([decipher.update(Buffer.from(encrypted,"base64url")),decipher.final()]).toString("utf8");
    if(clear!==mfaSecret)throw Error("Segredo MFA restaurado não confere.");
    const stamp=(mfaStep+1)*30000;
    const expectedToken=new TOTP({secret:mfaSecret}).generate({timestamp:stamp});
    if(new TOTP({secret:clear}).validate({token:expectedToken,timestamp:stamp,window:0})!==0)
      throw Error("Autenticador restaurado não confere.");
    const pk=await restored.query("select counter from account_passkeys where actor=$1",[mfaActor]);
    if(pk.rowCount!==1||Number(pk.rows[0].counter)!==7)throw Error("Contador WebAuthn divergente no restore.");
    const staleChallenge=await restored.query("select id from passkey_challenges where actor=$1 and expires_at<=now()",[mfaActor]);
    if(staleChallenge.rowCount!==1)throw Error("Desafio expirado não reconciliado.");
    // As migrations 007/008 protegem novas escritas mas preservam dados legados.
    // Validar também as linhas anteriores no clone, sem mudar o estado das constraints.
    const pending = await restored.query(`
      select format('alter table %I.%I validate constraint %I', n.nspname, t.relname, c.conname) as ddl
      from pg_constraint c join pg_class t on t.oid=c.conrelid
      join pg_namespace n on n.oid=t.relnamespace
      where n.nspname=current_schema() and not c.convalidated and c.contype in ('f','c')
      order by t.relname,c.conname`);
    await restored.query("begin");
    try {
      for (const { ddl } of pending.rows) await restored.query(ddl);
    } finally {
      await restored.query("rollback");
    }
    const bad = (
      await restored.query(
        "select count(*)::int n from orders o where o.subtotal<>(select coalesce(sum(i.amount),0) from items i where i.order_id=o.id)",
      )
    ).rows[0].n;
    if (bad) throw Error("Subtotal divergente.");
    const mismatch = await restored.query(`
      select id from maintenance_orders o where o.cost <> (
        select coalesce(sum((item->>'qty')::bigint*(item->>'cents')::bigint),0)
        from jsonb_array_elements(o.lines) item
      ) limit 1`);
    if (mismatch.rowCount) throw Error("Custo de manutenção divergente após a restauração.");
    const lives = (
      await restored.query(
        "select count(*)::int n from tires t where t.life is distinct from (select max(l.life) from tire_lives l where l.tire=t.id)",
      )
    ).rows[0].n;
    if (lives) throw Error("Vida do pneu divergente das vidas registradas.");
    const totals = await restored.query(
      "select approved from fleet_life_totals where tire=$1 and life=$2",
      [sample.tire, sample.life],
    );
    if (totals.rows[0]?.approved !== sample.approved + 1500)
      throw Error("Saldo aprovado divergente após a restauração.");
    const postings=await restored.query(
      `select coalesce(sum(p.cents),0)::int total from fleet_postings p
       join tire_movements m on m.id=p.movement where m.tire=$1 and m.life=$2`,
      [sample.tire,sample.life],
    );
    if(postings.rows[0].total!==totals.rows[0].approved)
      throw Error("A soma das competências difere do total efetivo da vida.");
    const trail=await restored.query(`select h.id from fleet_cpk_history h
      join fleet_postings p on p.id=h.event join tire_cost_decisions d on d.id=p.decision
      where h.tire=$1 and h.life=$2 and h.kind='compensacao' and h.cost_after-h.cost_before=100
        and p.cents=100 and p.period>d.period`,[sample.tire,sample.life]);
    if(!trail.rowCount) throw Error("Compensação entre meses sem histórico de CPK.");
    console.log(
      JSON.stringify(
        {
          result: "restaurado",
          mfaEnvelopeAndReplayStateVerified: true,
          passkeyCounterAndChallengeVerified: true,
          legacyConstraintsChecked: pending.rowCount,
          restoreAndVerifyMs: Date.now() - began,
          tables: Object.fromEntries(
            Object.entries(actual).map(([k, v]) => [k, v.rows]),
          ),
        },
        null,
        2,
      ),
    );
  } finally {
    await restored.end();
  }
} finally {
  for (const n of created)
    await owner.query("drop database " + n + " with (force)");
  await owner.end();
  rmSync(dir, { recursive: true, force: true });
}
