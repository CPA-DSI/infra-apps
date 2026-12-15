// D:\infra-apps\backend-Prisma\prismaClient.js

// Utilisez 'import' au lieu de 'require'
import { PrismaClient } from '@prisma/client';

// Utilisez le mot clé 'new' pour instancier la classe
// Les mots de passe des PC (session locale et administrateur) ne sortent jamais
// d'une requête par défaut : une relation « materiel » incluse en entier (tickets,
// commentaires, tableau de bord…) les enverrait sinon au navigateur. Les routes
// de gestion du parc les demandent avec omitMotsDePassePC() (constants/roles.js).
const prisma = new PrismaClient({
    omit: { materiels: { mdp_pc: true, mdp_admin: true } },
});

// Utilisez 'export default' au lieu de 'module.exports'
export default prisma;
