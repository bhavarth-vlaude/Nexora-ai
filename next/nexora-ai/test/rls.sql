\set ON_ERROR_STOP on
insert into auth.users values ('11111111-1111-1111-1111-111111111111','a@x.com','{"name":"A"}'), ('22222222-2222-2222-2222-222222222222','b@x.com','{}');
set role authenticated;
set test.uid = '11111111-1111-1111-1111-111111111111';
insert into conversations (id, user_id, title) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', auth.uid(), 'secret');
insert into messages (conversation_id, user_id, role, content) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', auth.uid(), 'user', 'hi');
insert into storage.objects (bucket_id, name) values ('media', auth.uid() || '/a.png');
insert into generated_videos (user_id, prompt) values (auth.uid(), 'v');
insert into usage_events (user_id, kind) values (auth.uid(), 'chat');

create function pg_temp.denied(q text) returns text language plpgsql as $$
declare n bigint;
begin
  execute q; get diagnostics n = row_count;
  if n > 0 then raise exception 'SECURITY HOLE: %', q; end if;
  return 'ok (0 rows)';
exception when insufficient_privilege then return 'ok (denied)';
end $$;

set test.uid = '22222222-2222-2222-2222-222222222222';
select pg_temp.denied('select * from conversations');
select pg_temp.denied('select * from messages');
select pg_temp.denied('select * from generated_videos');
select pg_temp.denied('select * from storage.objects');
select pg_temp.denied('update conversations set title = ''x''');
select pg_temp.denied('delete from messages');
select pg_temp.denied($q$insert into conversations (user_id) values ('11111111-1111-1111-1111-111111111111')$q$);
select pg_temp.denied($q$insert into messages (conversation_id,user_id,role,content) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',auth.uid(),'user','intrude')$q$);
select pg_temp.denied($q$insert into storage.objects (bucket_id,name) values ('media','11111111-1111-1111-1111-111111111111/evil.png')$q$);
select pg_temp.denied('update subscriptions set plan = ''pro''');
select pg_temp.denied('delete from usage_events');
set test.uid = '11111111-1111-1111-1111-111111111111';
select pg_temp.denied('delete from usage_events');
do $$ begin
  assert (select count(*) from messages) = 1, 'owner sees own message';
  assert (select plan from subscriptions) = 'free', 'signup trigger made subscription';
  assert (select name from profiles) = 'A' and (select count(*) from profiles) = 1, 'profile isolated';
end $$;
reset role; set role anon;
select pg_temp.denied('select * from conversations');
reset role;
\echo ALL RLS CHECKS PASSED
