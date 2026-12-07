-- Rollback for 151. Pending handoff codes are lost (they live 60 seconds anyway).
DROP TABLE IF EXISTS public.auth_handoffs;
