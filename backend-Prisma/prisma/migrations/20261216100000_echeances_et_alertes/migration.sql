-- Échéance facultative d'un document (garantie, contrat, licence) et dernier
-- palier de rappel envoyé par e-mail (60, 30 ou 7 jours ; NULL = aucun).
ALTER TABLE "documents" ADD COLUMN "date_echeance" DATE;
ALTER TABLE "documents" ADD COLUMN "dernier_rappel_jours" INTEGER;
CREATE INDEX "documents_date_echeance_idx" ON "documents"("date_echeance");

-- Date de la dernière alerte « stock bas » envoyée ; remise à NULL quand le
-- stock repasse au-dessus du seuil.
ALTER TABLE "produits" ADD COLUMN "alerte_stock_le" TIMESTAMP(6);
