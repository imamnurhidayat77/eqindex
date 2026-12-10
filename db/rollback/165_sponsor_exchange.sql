-- Rollback 165: drops the Sponsor Exchange tables (applications first).
DROP TABLE IF EXISTS public.ambassador_applications;
DROP TABLE IF EXISTS public.ambassador_briefs;
DROP TABLE IF EXISTS public.rider_sponsor_profiles;
