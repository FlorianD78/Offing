'use strict';
// Cron Vercel quotidien : palmarès du Vendée Globe, ménage + activité régulière (évite la mise en pause du projet Supabase gratuit après 7 jours sans requête)
const { handler, HttpError, vgEdition, prevEdition } = require('./_lib/util');
const { db } = require('./_lib/db');
const { vgStandings } = require('./leaderboard');

// podium au cumulé de l'édition précédente, une fois le délai d'envoi passé (12 h après la fin du mois), avant le ménage
async function vgArchive(now = new Date()) {
  const cur = vgEdition(now); if (vgEdition(new Date(now.getTime() - 12 * 3600_000)) !== cur) return null; // délai de grâce en cours
  const ed = prevEdition(cur); if (await db().vgArchived(ed)) return null;
  const podium = (await vgStandings(ed)).slice(0, 3);
  return { edition: ed, archived: await db().vgArchive(ed, podium) };
}

module.exports = handler(['GET'], async (req) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) throw new HttpError(401, 'non autorisé');
  const vg = await vgArchive();
  const deleted = await db().purge(Number(process.env.KEEP_DAYS) || 30);
  return { ok: true, deleted, vg };
});
