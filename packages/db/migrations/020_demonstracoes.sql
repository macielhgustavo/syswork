-- Sem vínculo com as tabelas das transportadoras e sem leitura por membership.
create table demo_requests (
  id uuid primary key default gen_random_uuid(),
  fingerprint text unique not null,
  contact varchar(96) not null,
  company varchar(96) not null,
  email varchar(254) not null,
  fleet text not null check (fleet in ('1–10','11–50','51–200','201+')),
  subject text not null check (subject in ('Demonstração','Contato comercial')),
  consent_version text not null check (consent_version='site-1'),
  received_at timestamptz not null default clock_timestamp()
);
create index demo_recent on demo_requests(received_at desc,id desc);
alter table demo_requests enable row level security;
alter table demo_requests force row level security;
create policy intake on demo_requests for insert with check (consent_version='site-1');
create policy staff_read on demo_requests for select using (internal_session());
grant insert(fingerprint,contact,company,email,fleet,subject,consent_version),select on demo_requests to syswork_runtime;
