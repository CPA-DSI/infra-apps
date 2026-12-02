-- Type d'intervention ASSISTANCE : accompagnement d'un utilisateur (créer un
-- calendrier, prise en main d'un logiciel, paramétrage, formation...), distinct
-- d'une panne. Ses sous-types sont validés par l'application
-- (SOUS_TYPES dans services/interventionService.js), pas par la base.
-- Aucune donnée existante n'est modifiée.

-- AlterEnum
ALTER TYPE "InterventionType" ADD VALUE 'ASSISTANCE' BEFORE 'AUTRE';
