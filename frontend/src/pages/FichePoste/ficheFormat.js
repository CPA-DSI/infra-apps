// Formats partagés par les fiches ouvertes depuis les étiquettes QR.
export const formatDate = (valeur) => (valeur ? new Date(valeur).toLocaleDateString('fr-FR') : null);

// Période d'une affectation : « Du … au … », ou « Depuis le … » si elle est en cours
export const periode = ({ date_debut, date_fin }) => (date_fin
  ? `Du ${formatDate(date_debut)} au ${formatDate(date_fin)}`
  : `Depuis le ${formatDate(date_debut)}`);
