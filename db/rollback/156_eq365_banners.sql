-- Rollback for 156. Every home banner is lost (their images stay in the
-- public bucket under previews/eq365-banner-*; delete them there if needed).
DROP TABLE IF EXISTS public.eq365_banners;
