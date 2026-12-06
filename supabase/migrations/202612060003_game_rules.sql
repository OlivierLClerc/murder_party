-- Shared, game-specific rules use the existing game membership RLS and Realtime
-- publication. The default headings carry no invented narrative or mechanics.
create function app_private.valid_game_rules(p_sections jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare
  v_section jsonb;
  v_id text;
  v_title text;
  v_seen text[] := array[]::text[];
  -- Match the Unicode whitespace removed by JavaScript String.trim().
  v_whitespace text := E' \t\n\r\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279);
begin
  if jsonb_typeof(p_sections) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_sections)>50 or octet_length(p_sections::text)>1048576 then return false; end if;
  for v_section in select value from jsonb_array_elements(p_sections) loop
    if jsonb_typeof(v_section) is distinct from 'object' or
       jsonb_typeof(v_section->'id') is distinct from 'string' or
       jsonb_typeof(v_section->'title') is distinct from 'string' or
       jsonb_typeof(v_section->'content') is distinct from 'string' then return false; end if;
    if v_section-array['id','title','content']::text[]<>'{}'::jsonb then return false; end if;
    v_id:=v_section->>'id';
    v_title:=v_section->>'title';
    if v_id collate "C" !~ '^[A-Za-z0-9_-]{1,100}$' or v_id=any(v_seen) or
       length(v_title)>120 or length(btrim(v_title,v_whitespace))=0 or
       length(v_section->>'content')>50000 then return false; end if;
    v_seen:=array_append(v_seen,v_id);
  end loop;
  return true;
end;
$$;
revoke all on function app_private.valid_game_rules(jsonb) from public,anon,authenticated;
grant execute on function app_private.valid_game_rules(jsonb) to authenticated,service_role;

alter table public.games add column rules jsonb not null default
  '[{"id":"pitch","title":"Pitch","content":""},{"id":"corruption","title":"Corruption","content":""},{"id":"objectifs","title":"Objectifs","content":""}]'::jsonb;
alter table public.games add constraint game_rules_valid check(app_private.valid_game_rules(rules));

create function public.save_game_rules(p_game_id uuid,p_sections jsonb,p_expected_sections jsonb default null) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not app_private.is_gm(p_game_id) then raise exception 'Accès réservé au maître du jeu de cette partie' using errcode='42501'; end if;
  if not app_private.valid_game_rules(p_sections) then
    raise exception 'Règles invalides : 50 rubriques maximum, identifiants uniques, titres de 1 à 120 caractères, contenus de 50 000 caractères maximum et ensemble limité à 1 Mio' using errcode='22023';
  end if;
  if p_expected_sections is not null and not app_private.valid_game_rules(p_expected_sections) then
    raise exception 'La version de référence des règles est invalide' using errcode='22023';
  end if;
  -- Only this column is replaced; concurrent renames and all other game metadata
  -- are preserved. The constraint also protects privileged direct SQL writes.
  update public.games set rules=p_sections where id=p_game_id and owner_id=auth.uid()
    and (p_expected_sections is null or rules=p_expected_sections);
  if not found then
    if p_expected_sections is not null then
      raise exception 'Les règles ont été modifiées depuis leur ouverture. Rechargez la version actuelle avant de réessayer' using errcode='40001';
    end if;
    raise exception 'Accès refusé' using errcode='42501';
  end if;
end;
$$;
revoke all on function public.save_game_rules(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_game_rules(uuid,jsonb,jsonb) to authenticated;
