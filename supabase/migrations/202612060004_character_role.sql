-- A character's narrative role is plain text, independent from the participant's
-- real first name. Retain the former identity fields and their values so older
-- clients remain compatible while newer clients omit those inputs entirely.
alter table public.characters
  add column role_description text not null default ''
  constraint character_role_description_length check (char_length(role_description) <= 2000);

create or replace function public.save_character(p_character jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
  v_id uuid := (p_character->>'id')::uuid;
  v_game uuid := (p_character->>'gameId')::uuid;
  v_item jsonb;
  v_position bigint;
begin
  if not app_private.is_gm(v_game) then raise exception 'Accès refusé' using errcode='42501'; end if;
  if exists(select 1 from public.characters where id=v_id and game_id<>v_game) then raise exception 'Personnage incompatible' using errcode='42501'; end if;
  if p_character ? 'roleDescription' and (
    jsonb_typeof(p_character->'roleDescription') is distinct from 'string' or
    char_length(p_character->>'roleDescription') > 2000
  ) then
    raise exception 'Le rôle doit être un texte de 2 000 caractères maximum' using errcode='22023';
  end if;
  if coalesce(p_character->>'portrait','')<>'' and (p_character->>'portrait') !~ '^placeholder:0[1-9]$' and not ((p_character->>'portrait') like v_game::text||'/'||v_id::text||'/%') then raise exception 'Portrait privé non valide'; end if;
  insert into public.characters(id,game_id,name,first_name,sex,age,portrait,accent,context,day_of,is_press,role_description)
  values(
    v_id,v_game,trim(p_character->>'name'),
    coalesce(p_character->>'firstName',''),coalesce(p_character->>'sex',''),
    case when p_character ? 'age' then (p_character->>'age')::integer else 25 end,
    coalesce(p_character->>'portrait',''),coalesce(nullif(p_character->>'accent',''),'#dce8ae'),
    coalesce(p_character->>'context',''),coalesce(p_character->>'dayOf',''),
    coalesce((p_character->>'isPress')::boolean,false),coalesce(p_character->>'roleDescription','')
  )
  on conflict(id) do update set
    name=excluded.name,
    first_name=case when p_character ? 'firstName' then excluded.first_name else characters.first_name end,
    sex=case when p_character ? 'sex' then excluded.sex else characters.sex end,
    age=case when p_character ? 'age' then excluded.age else characters.age end,
    portrait=excluded.portrait,accent=excluded.accent,context=excluded.context,day_of=excluded.day_of,
    is_press=case when p_character->>'isPress' is not null then excluded.is_press else characters.is_press end,
    role_description=case when p_character ? 'roleDescription' then excluded.role_description else characters.role_description end,
    updated_at=clock_timestamp()
  where characters.game_id=excluded.game_id;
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

revoke all on function public.save_character(jsonb) from public,anon,authenticated;
grant execute on function public.save_character(jsonb) to authenticated;
