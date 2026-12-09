-- 155: EQ365 round two (Imam 2026-12-09). Additive only.
--  * enquiries also carry "Ask an expert" questions and "Sell with EQ365"
--    requests (kind), which belong to no product;
--  * a horse listing can show one YouTube or Vimeo video;
--  * buyers review what they bought (hidden until an admin approves);
--  * signed-in users save listings.

ALTER TABLE public.eq365_enquiries ALTER COLUMN product_id DROP NOT NULL;
ALTER TABLE public.eq365_enquiries ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'product'
  CHECK (kind IN ('product', 'expert', 'seller'));
-- Extra answers per kind (horse details for experts, what to sell for sellers).
ALTER TABLE public.eq365_enquiries ADD COLUMN IF NOT EXISTS extra JSONB NOT NULL DEFAULT '{}'::JSONB;
DO $$ BEGIN
  ALTER TABLE public.eq365_enquiries ADD CONSTRAINT eq365_enquiries_product_kind CHECK (kind <> 'product' OR product_id IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS eq365_enquiries_kind_idx ON public.eq365_enquiries (kind, created_at DESC);

ALTER TABLE public.eq365_products ADD COLUMN IF NOT EXISTS video_url TEXT CHECK (length(video_url) <= 300);

CREATE TABLE IF NOT EXISTS public.eq365_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.eq365_orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.eq365_products(id) ON DELETE CASCADE,
  -- Shown as the author: the buyer's first name only.
  author TEXT NOT NULL CHECK (length(author) BETWEEN 1 AND 60),
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ,
  UNIQUE (order_id, product_id)
);
CREATE INDEX IF NOT EXISTS eq365_reviews_product_idx ON public.eq365_reviews (product_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS eq365_reviews_status_idx ON public.eq365_reviews (status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.eq365_saves (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.eq365_products(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, product_id)
);

ALTER TABLE public.eq365_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eq365_saves ENABLE ROW LEVEL SECURITY;
