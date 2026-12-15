# Opsætning: finance-ui mod kernen

Rækkefølge. Intet her ændrer kernens kode eller database.

## 1. Appens eget Supabase-projekt
1. Opret et NYT Supabase-projekt (ikke kernens). Notér Project URL og anon key.
2. Kør migrationerne med scriptet. Adgangskoden står kun i din egen terminal (Project Settings, Database, Connection string, Session pooler):
   ```
   $env:DATABASE_URL = "postgresql://postgres.<ref>:<adgangskode>@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
   npm run migrate            # viser målet og stopper
   npm run migrate -- --yes   # kører 0001 og 0002, hver i egen transaktion
   ```
   Alternativ: indsæt filerne i SQL Editor i rækkefølge.
3. Slå hook til: Authentication, Hooks, Custom Access Token, vælg `public.custom_access_token_hook`.
4. Authentication, Providers: slå selvregistrering fra (Allow new users to sign up: off). Brugere inviteres af en administrator.
5. JWT Signing Keys: brug asymmetriske nøgler (så kernen kan validere via JWKS). Se afsnit 4 om det.

## 2. Giv en bruger adgang (administrator)
Opret brugeren under Authentication, Users. Giv brugeren adgang i SQL Editor (kører som administrator):

```sql
insert into public.app_user_access (user_id, tenant_id, permissions, note)
values ('<user uuid>', '<kernens tenant uuid>', array['read.config','read.ledger'], 'Kun læsning');
-- kan bogføre:
-- array['read.config','read.ledger','journal.post']
```
Tabellen afviser alle andre rettigheder (check constraint). Brugere uden række får login, men ingen rettigheder i kernen.
Ændringer i rettigheder gælder fra brugerens næste token (log ud og ind, eller vent på udløb).

## 3. Registrér appen i kernen
En administrator med `apps.manage` kalder (appen selv har ikke den ret):

```
POST /v1/apps:register
{ "app_code": "finance-ui", "name": "Finance UI", "company_scope": null }
```
`company_scope`: liste af selskabs-id'er, hvis appen kun skal se bestemte selskaber. Kernens docs siger, at det begrænser events og extension-skrivning; jeg har ikke fundet, at det begrænser læsning eller bogføring.

## 4. Kernen skal stole på Supabase som udsteder
Kernen konfigureres (driftsindstilling, ikke kodeændring):
- `Auth:Authority` = `https://<projekt-ref>.supabase.co/auth/v1`
- `Auth:Audience` = `authenticated` (Supabase-tokens bærer det som `aud`; kernens standard er `financecore-api`)

Ikke verificeret: at kernens JwtBearer kan finde nøgler via `Authority` for Supabase. Det kræver en OIDC-discovery eller JWKS på den adresse. Hvis det fejler med `AUTH.TOKEN_INVALID`, er det første sted at kigge.

## 5. Kør appen
```
copy .env.example .env     # udfyld VITE_APP_SUPABASE_URL og VITE_APP_SUPABASE_ANON_KEY
npx vite                   # CORE_PROXY_TARGET peger på kernen (standard http://localhost:5000)
```
Kernens HTTP-API sender ingen CORS-headere, så browseren kalder `/core/...` på appens egen adresse, og dev-serveren (`vite.config.ts`) videresender. I produktion: server appen og en reverse proxy for `/core` på samme adresse (eller giv kernen CORS, som er en beslutning for kernens ejer).

## 6. Røgtest
1. Log ind. Selskabsvælgeren skal vise selskaber (ellers: se tokenets claims, jf. `jwt.io`, for `tenant_id`, `permissions`, `app_code`).
2. Kontoplan og saldobalance skal indlæse.
3. Opret en balancerende kladde, bogfør, tjek bilaget under Posteringer, tryk Bogfør igen på en kladde med uvist udfald og tjek, at der ikke kommer to bilag.

## Kontovedligehold (write.config)
Kontoplanen kan oprettes og vedligeholdes i appen af brugere, hvis token har `write.config`.
1. Kør `supabase/migrations/0004_account_maintenance.sql` på app-databasen (udvider kun tilladelseslisten med `write.config`).
2. Giv tilladelsen til den enkelte bruger: `update public.app_user_access set permissions = permissions || array['write.config'] where user_id = '<bruger-id>';`
3. Brugeren logger ud og ind igen, så tokenet får tilladelsen. Uden den er knapperne skjult, og kernen afviser kommandoerne.
Kernen skal køre en version med `gl-accounts:create/update/deactivate/reactivate` (kernens arbejdskopi, endnu ikke committet).

## Åbning af regnskabsår (period.admin)

Kør `supabase/migrations/0007_fiscal_year_open.sql`, giv brugeren `period.admin` (`update public.app_user_access set permissions = permissions || array['period.admin'] where user_id = '<bruger-id>';`) og log ind igen. Vedligehold → Regnskabsår åbner et år (`fiscal-years:open`).

## Aktivering af firmakode (company.activate)

Kør `supabase/migrations/0006_company_activation.sql`, giv brugeren `company.activate` (`update public.app_user_access set permissions = permissions || array['company.activate'] where user_id = '<bruger-id>';`) og log ind igen. Vedligehold → Aktivér kontrollerer klarheden (read.config) og aktiverer en kladde.

## Organisation (write.config og write.master)
Fanen Organisation viser firmakodegrupper, firmakoder, profitcentre og kostcentre og lader brugere med de rette tilladelser vedligeholde dem.
1. Kør `supabase/migrations/0005_organisation_maintenance.sql` på app-databasen (udvider tilladelseslisten med `write.master`).
2. Grupper og firmakodedata kræver `write.config` (se Kontovedligehold). Profit- og kostcentre kræver `write.master`: `update public.app_user_access set permissions = permissions || array['write.master'] where user_id = '<bruger-id>';`
3. Brugeren logger ud og ind igen. Nye firmakoder kan oprettes i appen (som kladde, med hovedbog, kalender og evt. gruppe) og flyttes mellem grupper. Landepakke og aktivering sker stadig med platformens kommandolinje.
Kernen skal køre en version med `company-groups:*`, `companies:create/update` og `group-memberships:assign` og have kørt migration 0083 (`financecore-platform db migrate`).

## Kopiering af opsætning (company.copy_setup)

Kør `supabase/migrations/0008_company_copy_setup.sql`, giv brugeren `company.copy_setup` (`update public.app_user_access set permissions = permissions || array['company.copy_setup'] where user_id = '<bruger-id>';`) og log ind igen. Kernen skal have migration 0085. Vedligehold → Kopiér opsætning kopierer kontoplan, nummerserier, indstillinger og moms fra en anden firmakode til en kladde.

## Udligning af åbne poster (clearing.post)

Kør `supabase/migrations/0009_clearing.sql`, giv brugeren `clearing.post` (`update public.app_user_access set permissions = permissions || array['clearing.post'] where user_id = '<bruger-id>' and app_code = 'finance-ui';`) og log ind igen. Kør 0009 efter orders_0003 (constraintet deles af alle fire apps). Debitorer og kreditorer → Udlign: vælg partner, markér betaling og fakturaer, fordel automatisk eller ret beløbene, og udlign helt eller delvist.

## Tilbageførsel af bilag og udligning (journal.reverse, clearing.reset)

Kør `supabase/migrations/0010_reversal.sql` efter 0009, giv brugeren `journal.reverse` og `clearing.reset` (se kommentaren i filen) og log ind igen. Posteringer → Bilag → vælg et bilag: «Tilbagefør bilag» og «Ophæv udligning». Et bilag med udlignede linjer kan først tilbageføres, når udligningen er ophævet.
