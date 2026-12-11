alter table policies add allow_reopen boolean not null default false;
alter table vehicles add plate_exception_reason text not null default '';
