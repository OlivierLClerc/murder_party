-- ENTRACTE. All confidential rows are protected by database authorization.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;
grant usage on schema app_private to authenticated;

create table public.game_masters (
  user_id uuid primary key references auth.users(id) on delete cascade,
  first_name text not null check (length(trim(first_name)) between 1 and 80),
  created_at timestamptz not null default now()
);
create table public.games (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.game_masters(user_id),
  name text not null check (length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);
create table public.characters (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  first_name text not null default '', sex text not null default '',
  age integer not null default 18 check (age between 0 and 150),
  portrait text not null default '',
  accent text not null default '#dce8ae' check (accent ~ '^#[0-9a-fA-F]{6}$'),
  context text not null default '', day_of text not null default '',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(id,game_id),
  check (length(context) <= 100000 and length(day_of) <= 100000),
  check (length(first_name) <= 80 and length(sex) <= 80)
);
create table public.character_relations (
  id uuid primary key default gen_random_uuid(), character_id uuid not null references public.characters(id) on delete cascade,
  name text not null, description text not null, position integer not null check(position >= 0),
  check (length(name) <= 120 and length(description) <= 10000)
);
create table public.character_secrets (
  id uuid primary key default gen_random_uuid(), character_id uuid not null references public.characters(id) on delete cascade,
  description text not null check (length(description) <= 10000), position integer not null check(position >= 0)
);
create table public.character_objectives (
  id uuid primary key default gen_random_uuid(), character_id uuid not null references public.characters(id) on delete cascade,
  description text not null check(length(description) <= 10000), points integer not null default 1 check(points between 0 and 100000),
  position integer not null check(position >= 0)
);
create table public.participants (
  id uuid primary key default gen_random_uuid(), game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  first_name text not null check(length(trim(first_name)) between 1 and 80),
  character_id uuid, active boolean not null default true, access_generation uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(), unique(id,game_id),
  unique(character_id), foreign key(character_id,game_id) references public.characters(id,game_id) on delete set null (character_id)
);
create table public.conversations (
  id uuid primary key default gen_random_uuid(), game_id uuid not null references public.games(id) on delete cascade,
  kind text not null check(kind in ('group','private')), participant_id uuid,
  created_at timestamptz not null default now(),
  check ((kind = 'group' and participant_id is null) or (kind = 'private' and participant_id is not null)),
  foreign key(participant_id,game_id) references public.participants(id,game_id) on delete cascade
);
create unique index one_group_per_game on public.conversations(game_id) where kind='group';
create unique index one_private_per_participant on public.conversations(participant_id) where kind='private';
create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key(conversation_id,user_id)
);
create table public.messages (
  id uuid primary key, conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid references auth.users(id) on delete set null, sender_name text not null,
  body text not null default '' check(length(body) <= 10000), created_at timestamptz not null default clock_timestamp()
);
create table public.message_attachments (
  id uuid primary key, message_id uuid not null unique references public.messages(id) on delete cascade,
  path text not null unique, name text not null check(length(name) between 1 and 255),
  mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp')),
  size bigint not null check(size between 1 and 5242880)
);
create table public.message_reads (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_read_at timestamptz not null default '-infinity', primary key(conversation_id,user_id)
);
-- Codes and rate limits cannot be selected through the public Data API.
create table app_private.access_codes (
  participant_id uuid primary key references public.participants(id) on delete cascade,
  code_hash text not null unique check(code_hash ~ '^[0-9a-f]{64}$'), created_at timestamptz not null default now()
);
-- Bind authorization to the immutable GoTrue session ID, not user-wide metadata.
-- A refreshed old token keeps its old session_id and cannot regain access when
-- the participant logs in again using a replacement code.
create table app_private.participant_sessions (
  session_id uuid primary key,
  participant_id uuid not null references public.participants(id) on delete cascade,
  access_generation uuid not null, created_at timestamptz not null default now()
);
create index participant_sessions_participant_idx on app_private.participant_sessions(participant_id);
create table app_private.login_limits (key text primary key, window_start timestamptz not null, attempts integer not null);
create index characters_game_idx on public.characters(game_id);
create index participants_game_idx on public.participants(game_id);
create index relations_character_idx on public.character_relations(character_id,position);
create index secrets_character_idx on public.character_secrets(character_id,position);
create index objectives_character_idx on public.character_objectives(character_id,position);
create index conversations_game_idx on public.conversations(game_id);
create index members_user_idx on public.conversation_members(user_id);
create index messages_history_idx on public.messages(conversation_id,created_at desc,id);
create index reads_user_idx on public.message_reads(user_id);

create function app_private.is_gm(p_game_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.games where id=p_game_id and owner_id=(select auth.uid()));
$$;
create function app_private.in_game(p_game_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app_private.is_gm(p_game_id) or exists(select 1 from public.participants p join app_private.participant_sessions s on s.participant_id=p.id and s.access_generation=p.access_generation where p.game_id=p_game_id and p.user_id=(select auth.uid()) and p.active and s.session_id::text=(select auth.jwt()->>'session_id'));
$$;
create function app_private.can_character(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.characters c where c.id=p_id and (app_private.is_gm(c.game_id) or exists(select 1 from public.participants p where p.character_id=c.id and p.game_id=c.game_id and p.user_id=(select auth.uid()) and app_private.in_game(c.game_id))));
$$;
create function app_private.can_conversation(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.conversations c join public.conversation_members m on m.conversation_id=c.id where c.id=p_id and m.user_id=(select auth.uid()) and app_private.in_game(c.game_id));
$$;
create function app_private.can_message(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.messages where id=p_id and app_private.can_conversation(conversation_id));
$$;
create function app_private.safe_uuid(p_value text) returns uuid language plpgsql immutable set search_path = '' as $$
begin return p_value::uuid; exception when invalid_text_representation then return null; end;
$$;
revoke all on all functions in schema app_private from public, anon, authenticated;
grant execute on function app_private.is_gm(uuid), app_private.in_game(uuid), app_private.can_character(uuid), app_private.can_conversation(uuid), app_private.can_message(uuid), app_private.safe_uuid(text) to authenticated;

alter table public.game_masters enable row level security;
alter table public.games enable row level security;
alter table public.characters enable row level security;
alter table public.character_relations enable row level security;
alter table public.character_secrets enable row level security;
alter table public.character_objectives enable row level security;
alter table public.participants enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_attachments enable row level security;
alter table public.message_reads enable row level security;
alter table app_private.access_codes enable row level security;
alter table app_private.participant_sessions enable row level security;
alter table app_private.login_limits enable row level security;

revoke all on public.game_masters, public.games, public.characters, public.character_relations, public.character_secrets, public.character_objectives, public.participants, public.conversations, public.conversation_members, public.messages, public.message_attachments, public.message_reads from anon, authenticated;
grant select on public.game_masters, public.games, public.characters, public.character_relations, public.character_secrets, public.character_objectives, public.participants, public.conversations, public.conversation_members, public.messages, public.message_attachments, public.message_reads to authenticated;
grant update(name) on public.games to authenticated;
grant delete on public.characters to authenticated;
grant all on all tables in schema public to service_role;
grant usage on schema app_private to service_role;
grant all on all tables in schema app_private to service_role;

create policy gm_self on public.game_masters for select to authenticated using(user_id=(select auth.uid()));
create policy game_read on public.games for select to authenticated using(app_private.in_game(id));
create policy game_rename on public.games for update to authenticated using(app_private.is_gm(id)) with check(app_private.is_gm(id));
create policy character_read on public.characters for select to authenticated using(app_private.can_character(id));
create policy character_delete on public.characters for delete to authenticated using(app_private.is_gm(game_id));
create policy relation_read on public.character_relations for select to authenticated using(app_private.can_character(character_id));
create policy secret_read on public.character_secrets for select to authenticated using(app_private.can_character(character_id));
create policy objective_read on public.character_objectives for select to authenticated using(app_private.can_character(character_id));
create policy participant_read on public.participants for select to authenticated using(app_private.is_gm(game_id) or (user_id=(select auth.uid()) and active and app_private.in_game(game_id)));
create policy conversation_read on public.conversations for select to authenticated using(app_private.can_conversation(id));
create policy member_read on public.conversation_members for select to authenticated using(app_private.can_conversation(conversation_id) and (user_id=(select auth.uid()) or exists(select 1 from public.conversations c where c.id=conversation_id and app_private.is_gm(c.game_id))));
create policy message_read on public.messages for select to authenticated using(app_private.can_conversation(conversation_id));
create policy attachment_read on public.message_attachments for select to authenticated using(app_private.can_message(message_id));
create policy receipt_read on public.message_reads for select to authenticated using(user_id=(select auth.uid()) and app_private.can_conversation(conversation_id));

-- Trigger-managed membership cannot be changed by participants or the frontend.
create function app_private.initialize_participant() returns trigger language plpgsql security definer set search_path='' as $$
declare v_owner uuid; v_group uuid; v_private uuid;
begin
  select owner_id into strict v_owner from public.games where id=new.game_id;
  select id into strict v_group from public.conversations where game_id=new.game_id and kind='group';
  insert into public.conversation_members values(v_group,new.user_id);
  insert into public.conversations(game_id,kind,participant_id) values(new.game_id,'private',new.id) returning id into v_private;
  insert into public.conversation_members values(v_private,new.user_id),(v_private,v_owner);
  return new;
end;
$$;
revoke all on function app_private.initialize_participant() from public,anon,authenticated;
create trigger participant_conversations after insert on public.participants for each row execute function app_private.initialize_participant();
create function app_private.remove_participant_memberships() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from public.conversation_members m using public.conversations c where m.conversation_id=c.id and c.game_id=old.game_id and m.user_id=old.user_id;
  return old;
end;
$$;
revoke all on function app_private.remove_participant_memberships() from public,anon,authenticated;
create trigger participant_membership_cleanup after delete on public.participants for each row execute function app_private.remove_participant_memberships();

create function public.create_game(p_name text) returns public.games language plpgsql security definer set search_path='' as $$
declare v_game public.games; v_conversation uuid;
begin
  if not exists(select 1 from public.game_masters where user_id=auth.uid()) then raise exception 'Accès refusé' using errcode='42501'; end if;
  insert into public.games(name,owner_id) values(trim(p_name),auth.uid()) returning * into v_game;
  insert into public.conversations(game_id,kind) values(v_game.id,'group') returning id into v_conversation;
  insert into public.conversation_members values(v_conversation,auth.uid());
  return v_game;
end;
$$;

create function public.save_character(p_character jsonb) returns void language plpgsql security definer set search_path='' as $$
declare v_id uuid := (p_character->>'id')::uuid; v_game uuid := (p_character->>'gameId')::uuid; v_item jsonb; v_position bigint;
begin
  if not app_private.is_gm(v_game) then raise exception 'Accès refusé' using errcode='42501'; end if;
  if exists(select 1 from public.characters where id=v_id and game_id<>v_game) then raise exception 'Personnage incompatible' using errcode='42501'; end if;
  if coalesce(p_character->>'portrait','')<>'' and (p_character->>'portrait') !~ '^placeholder:0[1-9]$' and not ((p_character->>'portrait') like v_game::text||'/'||v_id::text||'/%') then raise exception 'Portrait privé non valide'; end if;
  insert into public.characters(id,game_id,name,first_name,sex,age,portrait,accent,context,day_of)
  values(v_id,v_game,trim(p_character->>'name'),coalesce(p_character->>'firstName',''),coalesce(p_character->>'sex',''),(p_character->>'age')::integer,coalesce(p_character->>'portrait',''),coalesce(nullif(p_character->>'accent',''),'#dce8ae'),coalesce(p_character->>'context',''),coalesce(p_character->>'dayOf',''))
  on conflict(id) do update set name=excluded.name,first_name=excluded.first_name,sex=excluded.sex,age=excluded.age,portrait=excluded.portrait,accent=excluded.accent,context=excluded.context,day_of=excluded.day_of,updated_at=clock_timestamp() where characters.game_id=excluded.game_id;
  if not found then raise exception 'Personnage incompatible' using errcode='42501'; end if;
  delete from public.character_relations where character_id=v_id;
  delete from public.character_secrets where character_id=v_id;
  delete from public.character_objectives where character_id=v_id;
  for v_item,v_position in select value,ordinality from jsonb_array_elements(coalesce(p_character->'relations','[]')) with ordinality loop
    insert into public.character_relations(id,character_id,name,description,position) values((v_item->>'id')::uuid,v_id,coalesce(v_item->>'name',''),coalesce(v_item->>'description',''),v_position-1);
  end loop;
  for v_item,v_position in select value,ordinality from jsonb_array_elements(coalesce(p_character->'secrets','[]')) with ordinality loop
    insert into public.character_secrets(id,character_id,description,position) values((v_item->>'id')::uuid,v_id,coalesce(v_item->>'description',''),v_position-1);
  end loop;
  for v_item,v_position in select value,ordinality from jsonb_array_elements(coalesce(p_character->'objectives','[]')) with ordinality loop
    insert into public.character_objectives(id,character_id,description,points,position) values((v_item->>'id')::uuid,v_id,coalesce(v_item->>'description',''),(v_item->>'points')::integer,v_position-1);
  end loop;
end;
$$;

create function public.send_message(p_id uuid,p_conversation_id uuid,p_body text,p_attachment jsonb default null) returns uuid language plpgsql security definer set search_path='' as $$
declare v_name text; v_game uuid; v_existing public.messages; v_path text;
begin
  if not app_private.can_conversation(p_conversation_id) then raise exception 'Accès refusé' using errcode='42501'; end if;
  -- Serialize retries for the same client-generated ID before testing existence.
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select * into v_existing from public.messages where id=p_id;
  if found then
    if v_existing.sender_id=auth.uid() and v_existing.conversation_id=p_conversation_id then return p_id; end if;
    raise exception 'Identifiant indisponible' using errcode='42501';
  end if;
  if length(trim(coalesce(p_body,'')))=0 and p_attachment is null then raise exception 'Message vide'; end if;
  select game_id into v_game from public.conversations where id=p_conversation_id;
  select first_name into v_name from public.participants where game_id=v_game and user_id=auth.uid() and active;
  if v_name is null then select first_name into v_name from public.game_masters where user_id=auth.uid(); end if;
  if v_name is null then raise exception 'Expéditeur inconnu' using errcode='42501'; end if;
  if p_attachment is not null then
    v_path:=p_attachment->>'path';
    if v_path !~ ('^'||p_conversation_id::text||'/'||auth.uid()::text||'/'||p_id::text||'\.(jpg|jpeg|png|webp)$') then raise exception 'Pièce jointe non valide'; end if;
    if not exists(select 1 from storage.objects where bucket_id='attachments' and name=v_path) then raise exception 'Image absente'; end if;
  end if;
  insert into public.messages(id,conversation_id,sender_id,sender_name,body) values(p_id,p_conversation_id,auth.uid(),v_name,coalesce(p_body,''));
  if p_attachment is not null then
    insert into public.message_attachments(id,message_id,path,name,mime_type,size) values((p_attachment->>'id')::uuid,p_id,v_path,p_attachment->>'name',p_attachment->>'mime_type',(p_attachment->>'size')::bigint);
  end if;
  return p_id;
end;
$$;

create function public.mark_read(p_conversation_id uuid,p_through timestamptz) returns void language plpgsql security definer set search_path='' as $$
declare v_through timestamptz;
begin
  if not app_private.can_conversation(p_conversation_id) then raise exception 'Accès refusé' using errcode='42501'; end if;
  select max(created_at) into v_through from public.messages where conversation_id=p_conversation_id and created_at<=least(p_through,clock_timestamp());
  if v_through is null then return; end if;
  insert into public.message_reads(conversation_id,user_id,last_read_at) values(p_conversation_id,auth.uid(),v_through)
  on conflict(conversation_id,user_id) do update set last_read_at=greatest(message_reads.last_read_at,excluded.last_read_at);
end;
$$;

create function public.conversation_summaries(p_game_id uuid)
returns table(id uuid,game_id uuid,kind text,participant_id uuid,title text,last_message text,last_message_at timestamptz,unread bigint)
language sql stable security definer set search_path='' as $$
  select c.id,c.game_id,c.kind,c.participant_id,
    case when c.kind='group' then 'Conversation générale' when app_private.is_gm(c.game_id) then p.first_name else 'Maître du jeu' end,
    coalesce(nullif(latest.body,''),case when latest.id is not null then 'Image' else '' end),latest.created_at,
    (select count(*) from public.messages m where m.conversation_id=c.id and m.sender_id is distinct from auth.uid() and m.created_at>coalesce(r.last_read_at,'-infinity'::timestamptz))
  from public.conversations c
  left join public.participants p on p.id=c.participant_id
  left join public.message_reads r on r.conversation_id=c.id and r.user_id=auth.uid()
  left join lateral(select m.id,m.body,m.created_at from public.messages m where m.conversation_id=c.id order by m.created_at desc,m.id desc limit 1) latest on true
  where c.game_id=p_game_id and app_private.can_conversation(c.id)
  order by c.kind,latest.created_at desc nulls last,c.created_at;
$$;

-- Service-only helpers keep sensitive tables outside PostgREST's exposed schema.
create function public.set_access_code(p_participant_id uuid,p_hash text) returns void language plpgsql security definer set search_path='' as $$
begin
  insert into app_private.access_codes(participant_id,code_hash) values(p_participant_id,p_hash)
  on conflict(participant_id) do update set code_hash=excluded.code_hash,created_at=now();
  update public.participants set active=true,access_generation=gen_random_uuid() where id=p_participant_id;
  delete from app_private.participant_sessions where participant_id=p_participant_id;
end;
$$;
create function public.revoke_access_code(p_participant_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  delete from app_private.access_codes where participant_id=p_participant_id;
  update public.participants set active=false,access_generation=gen_random_uuid() where id=p_participant_id;
  delete from app_private.participant_sessions where participant_id=p_participant_id;
end;
$$;
create function public.lookup_access_code(p_hash text) returns table(user_id uuid,participant_id uuid,access_generation uuid) language sql stable security definer set search_path='' as $$
  select p.user_id,p.id,p.access_generation from app_private.access_codes c join public.participants p on p.id=c.participant_id where c.code_hash=p_hash and p.active;
$$;
create function public.register_participant_session(p_participant_id uuid,p_generation uuid,p_session_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  -- The row lock serializes registration with revoke/regenerate; a stale login
  -- can never register itself in a later generation.
  perform 1 from public.participants where id=p_participant_id and active and access_generation=p_generation for update;
  if not found then raise exception 'Code invalide ou révoqué' using errcode='42501'; end if;
  insert into app_private.participant_sessions(session_id,participant_id,access_generation) values(p_session_id,p_participant_id,p_generation);
end;
$$;
create function public.consume_login_attempt(p_key text) returns boolean language plpgsql security definer set search_path='' as $$
declare v_attempts integer;
begin
  insert into app_private.login_limits(key,window_start,attempts) values(p_key,now(),1)
  on conflict(key) do update set attempts=case when login_limits.window_start<now()-interval '10 minutes' then 1 else login_limits.attempts+1 end,
    window_start=case when login_limits.window_start<now()-interval '10 minutes' then now() else login_limits.window_start end
  returning attempts into v_attempts;
  delete from app_private.login_limits where window_start<now()-interval '1 day';
  return v_attempts<=20;
end;
$$;

revoke all on function public.create_game(text), public.save_character(jsonb),public.send_message(uuid,uuid,text,jsonb),public.mark_read(uuid,timestamptz),public.conversation_summaries(uuid),public.set_access_code(uuid,text),public.revoke_access_code(uuid),public.lookup_access_code(text),public.register_participant_session(uuid,uuid,uuid),public.consume_login_attempt(text) from public,anon,authenticated;
grant execute on function public.create_game(text),public.save_character(jsonb),public.send_message(uuid,uuid,text,jsonb),public.mark_read(uuid,timestamptz),public.conversation_summaries(uuid) to authenticated;
grant execute on function public.set_access_code(uuid,text),public.revoke_access_code(uuid),public.lookup_access_code(text),public.register_participant_session(uuid,uuid,uuid),public.consume_login_attempt(text) to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
('portraits','portraits',false,5242880,array['image/jpeg','image/png','image/webp']),
('attachments','attachments',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
create policy portrait_read on storage.objects for select to authenticated using (
  bucket_id='portraits' and (
    app_private.is_gm(app_private.safe_uuid((storage.foldername(name))[1])) or
    exists(select 1 from public.characters c where c.portrait=storage.objects.name and app_private.can_character(c.id))
  )
);
create policy portrait_upload on storage.objects for insert to authenticated with check (
  bucket_id='portraits' and array_length(storage.foldername(name),1)=2 and
  app_private.safe_uuid((storage.foldername(name))[2]) is not null and
  app_private.is_gm(app_private.safe_uuid((storage.foldername(name))[1]))
);
create policy portrait_delete on storage.objects for delete to authenticated using(bucket_id='portraits' and app_private.is_gm(app_private.safe_uuid((storage.foldername(name))[1])));
create policy image_read on storage.objects for select to authenticated using (
  bucket_id='attachments' and app_private.can_conversation(app_private.safe_uuid((storage.foldername(name))[1])) and
  exists(select 1 from public.message_attachments a where a.path=storage.objects.name and app_private.can_message(a.message_id))
);
create policy image_upload on storage.objects for insert to authenticated with check (
  bucket_id='attachments' and array_length(storage.foldername(name),1)=2 and (storage.foldername(name))[2]=(select auth.uid())::text and
  app_private.can_conversation(app_private.safe_uuid((storage.foldername(name))[1]))
);
-- Only unsent uploads can be removed by their uploader; committed images are immutable.
create policy image_cleanup on storage.objects for delete to authenticated using (
  bucket_id='attachments' and (storage.foldername(name))[2]=(select auth.uid())::text and
  app_private.can_conversation(app_private.safe_uuid((storage.foldername(name))[1])) and
  not exists(select 1 from public.message_attachments a where a.path=storage.objects.name)
);

alter publication supabase_realtime add table public.messages,public.message_attachments,public.message_reads,public.characters,public.character_relations,public.character_secrets,public.character_objectives,public.participants,public.conversations,public.games;
