-- Anonymous messages must be anonymous in database responses and replication,
-- not merely hidden by the user interface. The actual author never appears in
-- a published row, attachment URL, filename, or Storage owner metadata.
alter table public.characters add column is_press boolean not null default false;
alter table public.conversations drop constraint conversations_kind_check;
alter table public.conversations drop constraint conversations_check;
alter table public.conversations add constraint conversation_kind_supported check(kind in ('group','private','press'));
alter table public.conversations add constraint conversation_kind_participant check (
  (kind in ('group','press') and participant_id is null) or (kind='private' and participant_id is not null)
);
create unique index one_press_per_game on public.conversations(game_id) where kind='press';
insert into public.conversations(game_id,kind) select id,'press' from public.games;

alter table public.messages add column is_anonymous boolean not null default false;
alter table public.messages add constraint anonymous_sender_redacted check (
  not is_anonymous or (sender_id is null and sender_name='Anonyme')
);

create table app_private.message_authors (
  message_id uuid primary key references public.messages(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null
);
create index message_authors_user_idx on app_private.message_authors(user_id,message_id);
insert into app_private.message_authors(message_id,user_id) select id,sender_id from public.messages;

-- An upload reservation authorizes the Edge Function to write an anonymous
-- object with the service key. It is never exposed or published to Realtime.
create table app_private.anonymous_uploads (
  message_id uuid primary key,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  path text not null unique,
  created_at timestamptz not null default now()
);
create index anonymous_uploads_user_idx on app_private.anonymous_uploads(user_id);
alter table app_private.message_authors enable row level security;
alter table app_private.anonymous_uploads enable row level security;
revoke all on app_private.message_authors,app_private.anonymous_uploads from public,anon,authenticated;
grant all on app_private.message_authors,app_private.anonymous_uploads to service_role;

-- Press access comes from the current character assignment and current session,
-- never a stale membership row or client-provided role. No press memberships
-- are stored: active non-press participants submit, press characters only read,
-- and the GM has no access to the inbox.
create function app_private.is_press_receiver(p_game_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.participants p join public.characters c on c.id=p.character_id and c.game_id=p.game_id
    where p.game_id=p_game_id and p.user_id=auth.uid() and p.active and c.is_press and app_private.in_game(p_game_id));
$$;
revoke all on function app_private.is_press_receiver(uuid) from public,anon,authenticated;
grant execute on function app_private.is_press_receiver(uuid) to authenticated;

create or replace function app_private.can_conversation(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.conversations c where c.id=p_id and app_private.in_game(c.game_id) and (
    (c.kind='press' and exists(select 1 from public.participants p where p.game_id=c.game_id and p.user_id=auth.uid() and p.active)) or
    (c.kind<>'press' and exists(select 1 from public.conversation_members m where m.conversation_id=c.id and m.user_id=auth.uid()))
  ));
$$;
create or replace function app_private.can_message(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.messages m join public.conversations c on c.id=m.conversation_id
    where m.id=p_id and app_private.can_conversation(c.id) and (
      c.kind<>'press' or app_private.is_press_receiver(c.game_id) or
      exists(select 1 from app_private.message_authors a where a.message_id=m.id and a.user_id=auth.uid())
    ));
$$;
create function app_private.can_send_conversation(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.conversations c where c.id=p_id and app_private.can_conversation(c.id)
    and (c.kind<>'press' or not app_private.is_press_receiver(c.game_id)));
$$;
revoke all on function app_private.can_send_conversation(uuid) from public,anon,authenticated;
grant execute on function app_private.can_send_conversation(uuid) to authenticated;
drop policy message_read on public.messages;
create policy message_read on public.messages for select to authenticated using(app_private.can_message(id));

-- Press attachments only use the authenticated Edge upload and service-owned
-- neutral paths. Receivers cannot bypass their read-only inbox through Storage.
drop policy image_upload on storage.objects;
create policy image_upload on storage.objects for insert to authenticated with check (
  bucket_id='attachments' and array_length(storage.foldername(name),1)=2 and (storage.foldername(name))[2]=(select auth.uid())::text and
  app_private.can_send_conversation(app_private.safe_uuid((storage.foldername(name))[1])) and
  exists(select 1 from public.conversations c where c.id=app_private.safe_uuid((storage.foldername(storage.objects.name))[1]) and c.kind<>'press')
);

create or replace function public.create_game(p_name text) returns public.games
language plpgsql security definer set search_path='' as $$
declare v_game public.games; v_conversation uuid;
begin
  if not exists(select 1 from public.game_masters where user_id=auth.uid()) then raise exception 'Accès refusé' using errcode='42501'; end if;
  insert into public.games(name,owner_id) values(trim(p_name),auth.uid()) returning * into v_game;
  insert into public.conversations(game_id,kind) values(v_game.id,'group') returning id into v_conversation;
  insert into public.conversation_members values(v_conversation,auth.uid());
  insert into public.conversations(game_id,kind) values(v_game.id,'press');
  return v_game;
end;
$$;

create or replace function public.save_character(p_character jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare v_id uuid := (p_character->>'id')::uuid; v_game uuid := (p_character->>'gameId')::uuid; v_item jsonb; v_position bigint;
begin
  if not app_private.is_gm(v_game) then raise exception 'Accès refusé' using errcode='42501'; end if;
  if exists(select 1 from public.characters where id=v_id and game_id<>v_game) then raise exception 'Personnage incompatible' using errcode='42501'; end if;
  if coalesce(p_character->>'portrait','')<>'' and (p_character->>'portrait') !~ '^placeholder:0[1-9]$' and not ((p_character->>'portrait') like v_game::text||'/'||v_id::text||'/%') then raise exception 'Portrait privé non valide'; end if;
  insert into public.characters(id,game_id,name,first_name,sex,age,portrait,accent,context,day_of,is_press)
  values(v_id,v_game,trim(p_character->>'name'),coalesce(p_character->>'firstName',''),coalesce(p_character->>'sex',''),(p_character->>'age')::integer,coalesce(p_character->>'portrait',''),coalesce(nullif(p_character->>'accent',''),'#dce8ae'),coalesce(p_character->>'context',''),coalesce(p_character->>'dayOf',''),coalesce((p_character->>'isPress')::boolean,(select is_press from public.characters where id=v_id),false))
  on conflict(id) do update set name=excluded.name,first_name=excluded.first_name,sex=excluded.sex,age=excluded.age,portrait=excluded.portrait,accent=excluded.accent,context=excluded.context,day_of=excluded.day_of,is_press=excluded.is_press,updated_at=clock_timestamp() where characters.game_id=excluded.game_id;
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

create function public.own_message_ids(p_ids uuid[]) returns table(id uuid)
language sql stable security definer set search_path='' as $$
  select a.message_id from app_private.message_authors a
  where a.message_id=any(p_ids) and a.user_id=auth.uid()
    and app_private.can_message(a.message_id);
$$;

create function public.prepare_anonymous_upload(p_id uuid,p_conversation_id uuid) returns text
language plpgsql security definer set search_path='' as $$
declare v_kind text; v_path text; v_owner uuid; v_conversation uuid; v_existing public.messages;
begin
  if auth.uid() is null or not app_private.can_send_conversation(p_conversation_id) then
    raise exception 'Accès refusé' using errcode='42501';
  end if;
  select kind into v_kind from public.conversations where id=p_conversation_id;
  if v_kind not in ('group','press') then raise exception 'Envoi anonyme indisponible dans cette conversation' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select * into v_existing from public.messages where id=p_id;
  if found then
    if v_existing.conversation_id<>p_conversation_id or not v_existing.is_anonymous or
       not exists(select 1 from app_private.message_authors where message_id=p_id and user_id=auth.uid()) then
      raise exception 'Identifiant indisponible' using errcode='42501';
    end if;
    select path into v_path from public.message_attachments where message_id=p_id;
    if v_path is null then raise exception 'Message déjà envoyé sans image'; end if;
    return v_path;
  end if;
  v_path:=p_conversation_id::text||'/anonymous/'||p_id::text||'.jpg';
  insert into app_private.anonymous_uploads(message_id,conversation_id,user_id,path)
    values(p_id,p_conversation_id,auth.uid(),v_path) on conflict(message_id) do nothing;
  select user_id,conversation_id,path into v_owner,v_conversation,v_path from app_private.anonymous_uploads where message_id=p_id;
  if v_owner<>auth.uid() or v_conversation<>p_conversation_id then
    raise exception 'Identifiant indisponible' using errcode='42501';
  end if;
  return v_path;
end;
$$;

-- One signature only: old clients keep working through the default parameter,
-- while PostgREST cannot accidentally choose an unprotected legacy overload.
drop function public.send_message(uuid,uuid,text,jsonb);
create function public.send_message(
  p_id uuid,p_conversation_id uuid,p_body text,p_attachment jsonb default null,p_anonymous boolean default false
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_name text; v_game uuid; v_kind text; v_existing public.messages; v_path text; v_anonymous boolean;
begin
  if auth.uid() is null or not app_private.can_send_conversation(p_conversation_id) then
    raise exception 'Accès refusé' using errcode='42501';
  end if;
  if p_anonymous is null then raise exception 'Mode d’envoi invalide'; end if;
  select game_id,kind into v_game,v_kind from public.conversations where id=p_conversation_id;
  v_anonymous:=p_anonymous or v_kind='press';
  if v_anonymous and v_kind not in ('group','press') then
    raise exception 'Envoi anonyme indisponible dans cette conversation' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select * into v_existing from public.messages where id=p_id;
  if found then
    if v_existing.conversation_id=p_conversation_id and exists(
      select 1 from app_private.message_authors where message_id=p_id and user_id=auth.uid()
    ) then return p_id; end if;
    raise exception 'Identifiant indisponible' using errcode='42501';
  end if;
  if exists(select 1 from app_private.anonymous_uploads where message_id=p_id and
    (user_id<>auth.uid() or conversation_id<>p_conversation_id)) then
    raise exception 'Identifiant indisponible' using errcode='42501';
  end if;
  if length(trim(coalesce(p_body,'')))=0 and p_attachment is null then raise exception 'Message vide'; end if;
  select first_name into v_name from public.participants where game_id=v_game and user_id=auth.uid() and active;
  if v_name is null then select first_name into v_name from public.game_masters where user_id=auth.uid(); end if;
  if v_name is null then raise exception 'Expéditeur inconnu' using errcode='42501'; end if;
  if p_attachment is not null then
    v_path:=p_attachment->>'path';
    if v_anonymous then
      if v_path is null or v_path<>(p_conversation_id::text||'/anonymous/'||p_id::text||'.jpg') or
         not exists(select 1 from app_private.anonymous_uploads where message_id=p_id and conversation_id=p_conversation_id and user_id=auth.uid() and path=v_path) then
        raise exception 'Pièce jointe anonyme non valide';
      end if;
      -- A neutral path alone is insufficient: list/info endpoints can expose
      -- the Storage object owner. Anonymous files must have no user owner.
      if not exists(select 1 from storage.objects where bucket_id='attachments' and name=v_path and owner_id is null and owner is null) then
        raise exception 'Image anonyme absente ou non protégée';
      end if;
      if p_attachment->>'mime_type'<>'image/jpeg' then raise exception 'Format d’image anonyme non valide'; end if;
    else
      if v_path is null or v_path !~ ('^'||p_conversation_id::text||'/'||auth.uid()::text||'/'||p_id::text||'\.(jpg|jpeg|png|webp)$') then raise exception 'Pièce jointe non valide'; end if;
      if not exists(select 1 from storage.objects where bucket_id='attachments' and name=v_path) then raise exception 'Image absente'; end if;
    end if;
  end if;
  insert into public.messages(id,conversation_id,sender_id,sender_name,body,is_anonymous)
    values(p_id,p_conversation_id,case when v_anonymous then null else auth.uid() end,case when v_anonymous then 'Anonyme' else v_name end,coalesce(p_body,''),v_anonymous);
  insert into app_private.message_authors(message_id,user_id) values(p_id,auth.uid());
  if p_attachment is not null then
    insert into public.message_attachments(id,message_id,path,name,mime_type,size)
      values((p_attachment->>'id')::uuid,p_id,v_path,case when v_anonymous then 'image.jpg' else p_attachment->>'name' end,p_attachment->>'mime_type',(p_attachment->>'size')::bigint);
  end if;
  delete from app_private.anonymous_uploads where message_id=p_id;
  return p_id;
end;
$$;

create or replace function public.conversation_summaries(p_game_id uuid)
returns table(id uuid,game_id uuid,kind text,participant_id uuid,title text,last_message text,last_message_at timestamptz,unread bigint)
language sql stable security definer set search_path='' as $$
  select c.id,c.game_id,c.kind,c.participant_id,
    case when c.kind='group' then 'Conversation générale' when c.kind='press' then 'Presse' when app_private.is_gm(c.game_id) then p.first_name else 'Maître du jeu' end,
    coalesce(nullif(latest.body,''),case when latest.id is not null then 'Image' else '' end),latest.created_at,
    (select count(*) from public.messages m where m.conversation_id=c.id and app_private.can_message(m.id)
      and not exists(select 1 from app_private.message_authors a where a.message_id=m.id and a.user_id=auth.uid())
      and m.created_at>coalesce(r.last_read_at,'-infinity'::timestamptz))
  from public.conversations c
  left join public.participants p on p.id=c.participant_id
  left join public.message_reads r on r.conversation_id=c.id and r.user_id=auth.uid()
  left join lateral(select m.id,m.body,m.created_at from public.messages m where m.conversation_id=c.id and app_private.can_message(m.id) order by m.created_at desc,m.id desc limit 1) latest on true
  where c.game_id=p_game_id and app_private.can_conversation(c.id)
  order by c.kind,latest.created_at desc nulls last,c.created_at;
$$;

create or replace function public.mark_read(p_conversation_id uuid,p_through timestamptz) returns void
language plpgsql security definer set search_path='' as $$
declare v_through timestamptz;
begin
  if not app_private.can_conversation(p_conversation_id) then raise exception 'Accès refusé' using errcode='42501'; end if;
  select max(created_at) into v_through from public.messages where conversation_id=p_conversation_id and app_private.can_message(id) and created_at<=least(p_through,clock_timestamp());
  if v_through is null then return; end if;
  insert into public.message_reads(conversation_id,user_id,last_read_at) values(p_conversation_id,auth.uid(),v_through)
  on conflict(conversation_id,user_id) do update set last_read_at=greatest(message_reads.last_read_at,excluded.last_read_at);
end;
$$;

revoke all on function public.own_message_ids(uuid[]),public.prepare_anonymous_upload(uuid,uuid),public.send_message(uuid,uuid,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.own_message_ids(uuid[]),public.prepare_anonymous_upload(uuid,uuid),public.send_message(uuid,uuid,text,jsonb,boolean) to authenticated;
