-- Undo 135_sire_name_fixes.sql: drop the aliases it added (the trigger would
-- otherwise re-canonicalise), then restore the old sire spellings.
DELETE FROM sire_aliases WHERE alias IN (
  'Diamant B','ES Diamant B','Eurosport Diament B','ES Heartbreaker','Eurosport Heartbreaker',
  'Darco Oblensky','Euro Sport Darco Oblensky','Euro Sport Darcy Obolensky','Euro Sport Centarvos',
  'Pennsylvania','Anamore','Cabdulla du Tillard','Candyman','Cartell GNZ','Centarian',
  'Contendro 1','Corofino 2','Corofino OO','Quool du Boig Margot','Quool du bois margot','Roc de Cames');
UPDATE horses h SET sire = l.old_sire FROM sire_fix_log_135 l WHERE l.horse_id = h.id;
DROP TABLE IF EXISTS sire_fix_log_135;
