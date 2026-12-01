# Pokladna a rezervace vánočních stromků

Prodej vánočních stromků Tomáše Kasáka v **areálu Castle, Úpská 531, Svoboda nad Úpou**, sezóna **30. 11. – 23. 12. 2026**, denně 10–17 h. Prodává se **smrk stříbrný** a **jedle kavkazská** od místního pěstitele. Tomáš je OSVČ na volnou živnost, **neplátce DPH**. Platba hotově nebo QR kódem (kartou spíš ne).

Aplikace má dvě části:

1. **Pokladna** (pro prodávající, s přihlášením) – prodej, sklad, přehledy, účtenky, rezervace.
2. **Veřejná rezervace** (pro zákazníky, bez přihlášení) – zákazník si zamluví stromek na vybraný výdejní den.

Uživatel (Tomáš) není programátor a pracuje hlavně z mobilu (Honor Magic9, Chrome). Po každé změně napsat česky a srozumitelně, co je hotové a co má vyzkoušet. Jazyk rozhraní: čeština, časové pásmo Europe/Prague.

## Adresy a služby

| Co | Kde |
|---|---|
| Pokladna | https://stromky-pokladna.onrender.com (Render static site `stromky-pokladna`, publish dir `stromky/`) |
| Veřejná rezervace | https://vanocni-stromky-svoboda.onrender.com (Render static site `vanocni-stromky-svoboda`, publish dir `stromky/web/`) |
| Stará adresa rezervace | `stromky-pokladna.onrender.com/rezervace.html` → přesměruje na novou (je v rozeslaných odkazech, nemazat) |
| Doklad k tisku | `stromky-pokladna.onrender.com/doklad.html?id=<uuid prodeje>` |
| Databáze | Supabase projekt `ajbxynzxdyqbfjhpdyot` (org „pujcovna“, eu-west-2) – **sdílený s aplikací půjčovny REHARENT**; všechny tabulky a funkce pokladny mají předponu `stromky_`. Tabulek půjčovny (`clients`, `items`, `sales`…) se nedotýkat. |
| Repo | `tomaskasak/pujcovna_pomucek_APP`, složka `stromky/` (dříve samostatné repo `tomaskasak/stromky-pokladna`) |
| Render workspace | `tea-da8av23tqb8s739lt2kg` (účet vytvarimeaplikace@gmail.com) |

**Nasazení:** push do `main`. Obě služby na Renderu jsou napojené přes veřejnou URL repa, takže **automatický deploy po pushi nemusí proběhnout** – po pushi spustit deploy ručně (Render MCP `trigger_deploy` pro `srv-dc3f4pnavr4c73f7ddk0` = pokladna a `srv-dc68pn2jnfac73e1o9r0` = rezervace) a zkontrolovat stav `live`.

Bez build kroku: čisté HTML + JS, knihovny z CDN (`@supabase/supabase-js@2.45.4` z jsDelivr, `qrcodejs@1.0.0` z cdnjs – načítá se až při QR platbě).

## Soubory

- `index.html` + `app.js` – pokladna (jedna stránka, záložky Prodej / Rezerv. / Přehled / Sklad / Ceník přes `#hash`).
- `sw.js` – service worker pokladny: mezipaměť aplikace (vlastní soubory síť-napřed s 2,5s fallbackem, CDN z mezipaměti; **data z databáze nikdy**), příjem push upozornění. Při změně obsahu shellu zvednout `CACHE` verzi.
- `manifest.webmanifest`, `icon*.png/svg` – PWA, přidání na plochu.
- `doklad.html` – veřejný doklad k tisku (čte přes RPC `stromky_receipt`).
- `rezervace.html` – jen přesměrování na novou adresu.
- `web/index.html` – veřejná rezervační stránka (samostatná, vlastní styly).
- `supabase/functions/stromky-push/index.ts` – zdroj Edge Function (nasazená přes Supabase MCP, verify_jwt vypnuté).

## Přihlášení a oprávnění

- Jeden společný účet Supabase Auth `pokladna@stromky-pokladna.cz` s `app_metadata.stromky = true` (založený SQL insertem do `auth.users`). Heslo zná Tomáš – **nikdy ho nepsat do repa**. Změna hesla: SQL `update auth.users set encrypted_password = extensions.crypt('<nové>', extensions.gen_salt('bf')) where email = 'pokladna@stromky-pokladna.cz'`.
- RLS: všechny tabulky `stromky_*` jen pro přihlášeného personálu přes `stromky_is_staff()` (čte claim z JWT). Anonymní role nemá k tabulkám žádný přístup.
- Veřejnost smí jen 3 RPC (security definer): `stromky_public_offer()`, `stromky_reserve(...)`, `stromky_receipt(id)`.
- Sloupcová práva: prodeje jdou měnit jen přes `is_void`; mazání prodeje a rušení dokladu jen přes RPC `stromky_delete_sale` / `stromky_cancel_receipt` (kontrolují personál).
- Pokladna si ukládá poslední načtená data do `localStorage` (`stromky-cache-v1`) kvůli rychlému startu; při odhlášení se maže.

## Databáze (tabulky)

- `stromky_config` (jeden řádek `id='main'`): `prices` {smrk/jedle: {s,m,l,xl}}, `buy` (nákupní cena za kus), `stock` {smrk: n, jedle: n} (celkem nakoupeno, bez výšek; starý formát po výškách se sčítá), `account` (číslo účtu pro QR), `commission` (provize od druhého prodejce za kus), `issuer` {name, address, ico} na účtenku, `pickup_days` (seznam výdejních dnů rezervací), `max_per_day`, `extra_fee` {s,m,l,xl} příplatek za „hustší a hezčí“ kus.
- `stromky_sales`: `tree_type` smrk|jedle, `size` s|m|l|xl (= do 150 / 150–200 / 200–230 / nad 230 cm), `price`, `pay` cash|card|qr, `sold_at`, `sale_day`, `seller`, `is_void`, `receipt_no` + `receipt_at` (číslo dokladu, sekvence `stromky_receipt_seq`, formát `RRRR-0001`; po smazání posledního se číslo znovu použije).
- `stromky_reservations`: `code` (4 znaky), typ, výška, `pickup_day`, `name`, `phone` (+420…), `note`, `extra` (hustší a hezčí kus), `status` active|done|cancelled, `sale_id`. Max 3 aktivní na telefon, limit na den `max_per_day`, rezervace jen na `pickup_days`. Propadlé = aktivní s dnem v minulosti (uvolní se do skladu).
- `stromky_odbery`: odběry druhého prodejce (smrků, jedlí, poznámka) → provize podle `commission`. Do skladu se nepočítají.
- `stromky_days`: uzávěrka dne (`start_cash`, `counted_cash`), nepovinná.
- `stromky_push`: odběry push upozornění zařízení pokladny.
- `stromky_private_settings`: klíče `vapid_public`, `vapid_private`, `push_secret` – jen pro service role / definer funkce, **hodnoty nikam nekopírovat**.

## Funkce a upozornění

- `stromky_left(type)` – volné kusy = sklad − prodané − aktivní rezervace od dneška (null = sklad nezadán = bez omezení).
- Push na novou rezervaci: trigger `stromky_reservation_push` → `pg_net` POST na Edge Function `stromky-push` (hlavička `x-push-secret`) → Web Push (VAPID) do všech zařízení v `stromky_push`. Zapíná se v pokladně v záložce Rezerv. → „Zapnout upozornění“ (v každém telefonu zvlášť). Stejný princip jako v aplikaci školky (`tomaskasak/skolka-app`). **Neposílat data zákazníků přes třetí strany** (např. ntfy.sh) – bylo zamítnuto.

## Funkce pokladny (stručně)

- Prodej na dvě ťuknutí (druh+výška → hotově / kartou / QR), slevy −50/−100, „Vrátit“ do 6 s, mazání prodeje s dvojím potvrzením.
- QR platba ve formátu SPD (IBAN se počítá z čísla účtu v Ceníku), „Zaplaceno“ potvrzuje prodávající ručně.
- Účtenky jen na vyžádání: číslo dokladu, odeslání e-mailem (mailto) nebo SMS (sms:) s odkazem na `doklad.html`, zrušení dokladu.
- Přehled dne a sezóny (hotově/karta/QR), CSV export evidence příjmů a odběrů, uzávěrka dne.
- Sklad po druzích, volné kusy na hlavní obrazovce (s rezervacemi).
- Rezervace: plán po dnech („Připravit: …“), Vydat = prodej s cenou vč. příplatku, Zrušit/Smazat, výdejní dny a limit v záložce Rezerv., příplatky v Ceníku.

## Další materiály (mimo repo)

Letáky, ceníky A4, nápis STROMKY, šipka a cedule „V nepřítomnosti volejte“ jsou v artifactu Claude (Design canvas „Leták – vánoční stromky“), ne v tomto repu. Listy na šířku nesmí mít v canvasu `paper: a4` (jinak se při exportu PDF zmenší na výšku stránky).

## Stav a otevřené věci

- Aktuální ceny (Kč): smrk 380 / 490 / 690 / 990, jedle 490 / 690 / 1 090 / 1 490 (do 150 / 150–200 / 200–230 / nad 230 cm). Příplatek hustší a hezčí: 100 Kč do 150 cm, 150 Kč od 150 cm.
- Výdejní dny rezervací: 4., 5., 11., 12., 18., 19. a 22. 12., limit 15 na den.
- V `stromky_reservations` zůstal testovací řádek s kódem `TEST` (stav zrušeno) – smazat.
- Fotky smrku a jedle pro rezervační stránku zatím chybí (místo nich ilustrace; pole `PHOTOS` ve `web/index.html`, obrázky do `web/foto/`). Jednu fotku použít i jako `og:image`.
- Push upozornění zatím nemá zapnuté žádné zařízení – ověřit na Tomášově telefonu.
- Tlačítko „Kartou“ v pokladně zůstává, i když se kartou zatím neplatí.
- Supabase je rozdělený na dva účty: půjčovna + stromky pod starým osobním e-mailem, školka pod vytvarimeaplikace@gmail.com. Tomáš to zvažuje sjednotit (pozvat vytvarimeaplikace@gmail.com do org „pujcovna“ jako Owner).

## Pravidla

- Hesla, klíče a tajné hodnoty nikdy do repa, do CLAUDE.md ani do chatu.
- Změny databáze dělat jako migrace (Supabase MCP `apply_migration`), u každé nové tabulky RLS jen pro `stromky_is_staff()` a nic pro `anon`.
- Po změně pushnout a ručně spustit deploy obou služeb na Renderu; ověřit stav `live`.
- Nic nemazat v datech prodejů bez výslovného souhlasu Tomáše (je to evidence příjmů pro kontrolu).
