import { createClient } from '@supabase/supabase-js';
import GATE from '@/data/gate-settings.json';
// The sign-in switch lives in src/data/gate-settings.json; GitHub variables override it when set.
export const apiUrl = import.meta.env.VITE_GAMEPASS_API_URL || GATE.apiUrl;
const GATE_MODE = import.meta.env.VITE_GATE_ENABLED || GATE.gateEnabled;
// The PenGame Supabase project (sign-in only). The URL and publishable key are public by design;
// repo variables VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY override them.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://isdikaghisuptqthlqqw.supabase.co';
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_Skg0BrZbf1Qdqp6pDDT8ag_-WHgN3S3';
export const auth = SUPABASE_URL && SUPABASE_KEY ? createClient(SUPABASE_URL, SUPABASE_KEY) : null;
// Games moved behind the full lock (VITE_LOCKED_GAMES, matching the Worker's LOCKED_GAMES).
// Only used while the sign-in gate is on; until then every game opens from its usual address.
// VITE_GATE_ENABLED: 'true' = sign-in for every game; 'locked' = only for the games in VITE_LOCKED_GAMES.
export const gateOn = ['true', 'locked'].includes(GATE_MODE) && Boolean(apiUrl && auth);
export const LOCKED_GAMES = (import.meta.env.VITE_LOCKED_GAMES || GATE.lockedGames || '').split(',').map(s => s.trim()).filter(Boolean);
export const gateFor = (id) => gateOn && (GATE_MODE === 'true' || LOCKED_GAMES.includes(id));
export const lockedPlayUrl = (id) => (gateOn && LOCKED_GAMES.includes(id) ? `${apiUrl.replace(/\/$/, '')}/g/${id}/` : null);
export async function passApi(path, body) {
  if (!apiUrl) throw new Error('Game Pass is being connected. Membership sales are not open yet.');
  const session = auth ? (await auth.auth.getSession()).data.session : null;
  const response = await fetch(`${apiUrl}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Unable to connect. Please try again.');
  return data;
}
