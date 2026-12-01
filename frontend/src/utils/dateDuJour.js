// Date du jour au format AAAA-MM-JJ, dans le fuseau local du navigateur.
// À utiliser pour dater les noms de fichiers d'export : new Date().toISOString()
// donne la date UTC, soit la veille entre 0 h et 3 h à Madagascar (UTC+3).
import dayjs from 'dayjs';

export const dateDuJour = (maintenant = new Date()) => dayjs(maintenant).format('YYYY-MM-DD');
