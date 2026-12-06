-- =========================================================
-- Échoppe : objets « en vedette », mis en avant en haut de l'échoppe
-- =========================================================

alter table public.objets add column if not exists vedette boolean not null default false;

-- Ajoute le champ « vedette » aux objets renvoyés par portail_etat,
-- sans réécrire le reste de la fonction.
do $$
declare d text;
begin
  select pg_get_functiondef('public.portail_etat'::regproc) into d;
  if position('''vedette''' in d) = 0 then
    d := replace(d, '''rarete'', ca.rarete)', '''rarete'', ca.rarete, ''vedette'', o.vedette)');
    if position('''vedette''' in d) = 0 then
      raise exception 'portail_etat : bloc des objets introuvable';
    end if;
    execute d;
  end if;
end $$;
