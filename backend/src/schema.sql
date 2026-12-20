-- Databázové schéma pro Půjčovnu rehabilitačních pomůcek
-- Skript je idempotentní (lze spustit opakovaně).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  category TEXT,
  quantity_total INTEGER NOT NULL DEFAULT 1,
  daily_rate INTEGER NOT NULL DEFAULT 0,
  -- cenové úrovně dle počtu dní výpůjčky, např. [{"days":1,"rate":250},{"days":14,"rate":230}]
  price_tiers JSONB NOT NULL DEFAULT '[]'::jsonb,
  service_flag BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Fotky pomůcek — uložené přímo v databázi (žádné samostatné úložiště
-- navíc), appka je zmenší/zkomprimuje v prohlížeči před nahráním, ať se
-- databáze zbytečně nenafukuje.
CREATE TABLE IF NOT EXISTS item_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  data BYTEA NOT NULL,
  content_type TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_item_photos_item ON item_photos(item_id);

CREATE TABLE IF NOT EXISTS reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- klient se nesmí smazat, pokud má na sebe navázanou (i historickou) výpůjčku
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  -- pomůcku lze smazat i s historickými výpůjčkami (jen ne s aktivní) — proto SET NULL
  item_id UUID REFERENCES items(id) ON DELETE SET NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  start_date DATE NOT NULL,
  -- NULL = datum vrácení zatím není známé (flexibilní výpůjčka) — cena se do
  -- ukončení počítá odhadem podle dní k dnešnímu dni, viz frontend
  end_date DATE,
  deposit INTEGER NOT NULL DEFAULT 0,
  price INTEGER NOT NULL DEFAULT 0,
  -- pending/rejected = žádost podaná z veřejné stránky, čeká na vyřízení obsluhou
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'returned', 'rejected')),
  payment_status TEXT NOT NULL DEFAULT 'nezaplaceno' CHECK (payment_status IN ('nezaplaceno', 'zaloha', 'zaplaceno')),
  returned_at DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Rozšíření CHECK na status o 'pending'/'rejected' i pro databázi založenou před touto verzí
-- (constraint bez explicitního jména dostal od PostgreSQL výchozí název reservations_status_check).
ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_status_check;
ALTER TABLE reservations ADD CONSTRAINT reservations_status_check CHECK (status IN ('pending', 'active', 'returned', 'rejected'));

-- Umožnit flexibilní výpůjčky bez pevného data vrácení i v databázi založené
-- před touto verzí (end_date původně NOT NULL).
ALTER TABLE reservations ALTER COLUMN end_date DROP NOT NULL;

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  -- nepovinné — platba se dá zapsat i bez vazby na konkrétní výpůjčku
  reservation_id UUID REFERENCES reservations(id) ON DELETE SET NULL,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount INTEGER NOT NULL DEFAULT 0,
  method TEXT,
  variable_symbol TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Propojení plateb s výpůjčkou i v databázi založené před touto verzí.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS reservation_id UUID REFERENCES reservations(id) ON DELETE SET NULL;

-- Doplňkové služby s nestandardní cenou (doprava za km, montáž, výjezd
-- technika apod.) — na rozdíl od items (denní/měsíční sazba) je tu cena
-- jen popisný text. Plní a aktualizuje týdenní synchronizace ceníku z webu
-- (viz routes/cron.js), řádky se při každé synchronizaci celé nahradí.
CREATE TABLE IF NOT EXISTS services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  price_text TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prodej kusu z půjčovny (klient si pomůcku koupí) — prodaný kus ubude z
-- quantity_total. item_name je kopie názvu, aby historie přežila smazání pomůcky.
CREATE TABLE IF NOT EXISTS sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  item_id UUID REFERENCES items(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  -- výpůjčka, ze které prodej vznikl (klient si půjčenou pomůcku nechal)
  reservation_id UUID REFERENCES reservations(id) ON DELETE SET NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  price INTEGER NOT NULL DEFAULT 0,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE payments ADD COLUMN IF NOT EXISTS sale_id UUID REFERENCES sales(id) ON DELETE CASCADE;

-- ordered = klient si zboží objednal/zarezervoval na pozdější datum (date),
-- kus z půjčovny je do potvrzení blokovaný, ale ze skladu ještě neubyl;
-- completed = skutečně prodáno; cancelled = objednávka zrušena
ALTER TABLE sales ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'completed';

-- Pevná měsíční sazba (např. postele 1500 Kč/měsíc) — u výpůjček od 28 dní se
-- počítá každý započatý měsíc místo denní sazby. NULL = jen denní sazby.
ALTER TABLE items ADD COLUMN IF NOT EXISTS monthly_rate INTEGER;
ALTER TABLE sales DROP CONSTRAINT IF EXISTS sales_status_check;
ALTER TABLE sales ADD CONSTRAINT sales_status_check CHECK (status IN ('ordered', 'completed', 'cancelled'));

CREATE INDEX IF NOT EXISTS idx_sales_client ON sales(client_id);
CREATE INDEX IF NOT EXISTS idx_payments_sale ON payments(sale_id);
CREATE INDEX IF NOT EXISTS idx_reservations_client ON reservations(client_id);
CREATE INDEX IF NOT EXISTS idx_reservations_item ON reservations(item_id);
CREATE INDEX IF NOT EXISTS idx_reservations_status ON reservations(status);
CREATE INDEX IF NOT EXISTS idx_payments_client ON payments(client_id);
CREATE INDEX IF NOT EXISTS idx_payments_reservation ON payments(reservation_id);

-- Supabase ke každé tabulce ve schématu "public" automaticky vystaví
-- i veřejné REST API (PostgREST) — bez RLS by přes něj (s veřejným "anon"
-- klíčem projektu) šlo číst i tabulku users (včetně password_hash). Appka
-- se k databázi připojuje přímo přes vlastníka (roli z DATABASE_URL), na
-- kterou se RLS nevztahuje, takže tohle appku nijak neomezí.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE items ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE services ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;

-- Podepsané předávací protokoly. html = přesná podoba protokolu v okamžiku
-- podpisu (vyplněná políčka, podpisy jako obrázky, tehdejší ceník), aby se
-- uložený protokol pozdějšími změnami v appce nezměnil.
CREATE TABLE IF NOT EXISTS protocols (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID REFERENCES clients(id) ON DELETE SET NULL,
  reservation_ids UUID[] NOT NULL,
  html TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_protocols_reservations ON protocols USING GIN (reservation_ids);
ALTER TABLE protocols ENABLE ROW LEVEL SECURITY;
-- upravitelná podoba protokolu (políčka, zaškrtávátka, podpisy), aby šel znovu
-- otevřít, upravit a přeuložit; html výše je podoba k tisku
ALTER TABLE protocols ADD COLUMN IF NOT EXISTS form_html TEXT;
ALTER TABLE protocols ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
