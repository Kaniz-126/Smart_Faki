import { getSettings } from '../models/Settings.js';
import { audit, httpError, pick } from '../utils/helpers.js';

export async function get(req, res) {
  res.json({ success: true, data: await getSettings() });
}

export async function update(req, res) {
  const settings = await getSettings();
  const changes = pick(req.body, ['methods', 'multiFactor', 'lateAfterMinutes']);
  const before = settings.toObject();
  settings.set(changes);

  const enabled = Object.entries(settings.toObject().methods).filter(([, on]) => on).map(([m]) => m);
  if (!enabled.length) throw httpError(400, 'Enable at least one attendance method');
  if (settings.multiFactor.enabled) {
    const factors = [...new Set(settings.multiFactor.factors)];
    if (factors.length < 2) throw httpError(400, 'Multi-factor needs at least two methods');
    if (factors.some((f) => !enabled.includes(f))) throw httpError(400, 'Every multi-factor method must also be enabled');
    settings.multiFactor.factors = factors;
  }

  await settings.save();
  await audit(req, 'settings.update', 'Settings', settings._id, { before: pick(before, Object.keys(changes)), after: changes });
  res.json({ success: true, data: settings });
}
