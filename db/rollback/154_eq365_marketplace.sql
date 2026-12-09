-- Rollback for 154. Every EQ365 product, order and enquiry is lost.
DROP TABLE IF EXISTS public.eq365_enquiries;
DROP TABLE IF EXISTS public.eq365_orders;
DROP TABLE IF EXISTS public.eq365_products;
DROP TABLE IF EXISTS public.eq365_categories;
