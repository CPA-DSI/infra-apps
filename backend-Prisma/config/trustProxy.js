// Réglage Express « trust proxy », lu dans TRUST_PROXY.
//
// Derrière un reverse proxy (Apache, Nginx, IIS, hébergeur…), req.ip vaut l'adresse du
// proxy pour toutes les requêtes : les limiteurs de débit mettraient alors tous
// les utilisateurs dans le même compteur. Avec le bon réglage, Express lit la
// vraie adresse cliente dans X-Forwarded-For.
//
// À l'inverse, faire confiance au proxy sans en avoir un permettrait à un client
// de choisir son adresse (en-tête X-Forwarded-For forgé) et de contourner les
// limites. D'où la valeur par défaut : aucune confiance.
//
// Valeurs acceptées :
//   (vide)            pas de proxy (défaut)
//   1, 2…             nombre de proxys devant le serveur (recommandé : 1)
//   loopback, IP…     adresse(s) ou plage(s) des proxys, séparées par des virgules
//   true / false      « true » fait confiance à tout : à éviter
export const parseTrustProxy = (value) => {
    const raw = (value ?? '').trim();
    if (raw === '' || raw.toLowerCase() === 'false') return false;
    if (raw.toLowerCase() === 'true') return true;
    if (/^\d+$/.test(raw)) return Number(raw);
    return raw;
};
