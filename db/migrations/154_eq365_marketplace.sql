-- 154: EQ365 marketplace (Charles 2026-12-09): EQMarket (gear, sponsor
-- deals), EQSupplements and EQX (horses for sale, lease, syndication,
-- embryos). Admin runs the catalogue. Gear and supplements are bought by card
-- (Stripe Checkout), EQX horses are enquiries only: the platform never takes
-- money for a horse.
-- Safe to re-run. Rollback: db/rollback/154_eq365_marketplace.sql
CREATE TABLE IF NOT EXISTS public.eq365_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market TEXT NOT NULL CHECK (market IN ('market', 'supplements', 'x')),
  slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 60),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  sort INT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (market, slug)
);

CREATE TABLE IF NOT EXISTS public.eq365_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 90),
  market TEXT NOT NULL CHECK (market IN ('market', 'supplements', 'x')),
  category_id UUID REFERENCES public.eq365_categories(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  summary TEXT CHECK (length(summary) <= 200),
  description TEXT CHECK (length(description) <= 8000),
  brand TEXT CHECK (length(brand) <= 80),
  condition TEXT CHECK (condition IN ('new', 'used')),
  -- buy = add to cart and pay by card, enquire = message the seller.
  sale_mode TEXT NOT NULL DEFAULT 'buy' CHECK (sale_mode IN ('buy', 'enquire')),
  price_cents INT CHECK (price_cents >= 0),
  shipping_cents INT NOT NULL DEFAULT 0 CHECK (shipping_cents >= 0),
  stock INT CHECK (stock >= 0),
  -- EQX: what kind of listing and which EQIndex horse it is.
  listing_type TEXT CHECK (listing_type IN ('sale', 'lease', 'syndicate', 'embryo')),
  horse_id UUID REFERENCES public.horses(id) ON DELETE SET NULL,
  details JSONB NOT NULL DEFAULT '{}'::JSONB,
  seller_name TEXT CHECK (length(seller_name) <= 100),
  seller_email TEXT CHECK (length(seller_email) <= 200),
  region TEXT CHECK (length(region) <= 60),
  images TEXT[] NOT NULL DEFAULT '{}',
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'live', 'sold', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (sale_mode = 'enquire' OR price_cents IS NOT NULL),
  CHECK (market <> 'x' OR sale_mode = 'enquire')
);
CREATE INDEX IF NOT EXISTS eq365_products_shop_idx ON public.eq365_products (market, status, featured DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.eq365_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ref TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'shipped', 'cancelled')),
  buyer_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  buyer_name TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  buyer_phone TEXT,
  address JSONB NOT NULL,
  -- Snapshot of what was bought: [{product_id, title, unit_cents, qty}].
  lines JSONB NOT NULL,
  subtotal_cents INT NOT NULL CHECK (subtotal_cents >= 0),
  shipping_cents INT NOT NULL CHECK (shipping_cents >= 0),
  total_cents INT NOT NULL CHECK (total_cents >= 0),
  stripe_session_id TEXT,
  stripe_payment_intent TEXT,
  tracking TEXT,
  admin_note TEXT,
  paid_at TIMESTAMPTZ,
  shipped_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS eq365_orders_status_idx ON public.eq365_orders (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.eq365_enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.eq365_products(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  email TEXT NOT NULL CHECK (length(email) <= 200),
  phone TEXT CHECK (length(phone) <= 40),
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 2000),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'replied', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS eq365_enquiries_status_idx ON public.eq365_enquiries (status, created_at DESC);

ALTER TABLE public.eq365_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eq365_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eq365_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eq365_enquiries ENABLE ROW LEVEL SECURITY;

-- Starting categories, admin edits them in Admin > EQ365 > Categories.
INSERT INTO public.eq365_categories (market, slug, name, sort) VALUES
  ('market', 'saddles', 'Saddles', 1), ('market', 'bridles-tack', 'Bridles & tack', 2),
  ('market', 'rugs', 'Rugs', 3), ('market', 'boots-protection', 'Boots & protection', 4),
  ('market', 'rider-wear', 'Rider wear', 5), ('market', 'floats-trucks', 'Floats & trucks', 6),
  ('market', 'sponsor-deals', 'Sponsor deals', 7),
  ('supplements', 'joints-mobility', 'Joints & mobility', 1), ('supplements', 'calming', 'Calming', 2),
  ('supplements', 'hoof-coat', 'Hoof & coat', 3), ('supplements', 'performance', 'Performance', 4),
  ('supplements', 'feeds-balancers', 'Feeds & balancers', 5),
  ('x', 'for-sale', 'For sale', 1), ('x', 'for-lease', 'For lease', 2),
  ('x', 'syndication', 'Syndication', 3), ('x', 'embryos', 'Embryos', 4)
ON CONFLICT (market, slug) DO NOTHING;
