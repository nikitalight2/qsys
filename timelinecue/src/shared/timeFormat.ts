// Nikita Visual Arts – nikitavisual.art
// Time formatting and parsing helpers.

/** Format seconds as HH:MM:SS.mmm. Negative values get a leading '-'. */
export function formatHMS(sec: number): string {
  if (!Number.isFinite(sec)) sec = 0;
  const neg = sec < 0;
  let ms = Math.round(Math.abs(sec) * 1000);
  const h = Math.floor(ms / 3600000); ms -= h * 3600000;
  const m = Math.floor(ms / 60000); ms -= m * 60000;
  const s = Math.floor(ms / 1000); ms -= s * 1000;
  const out = `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)}.${pad(ms, 3)}`;
  return neg ? `-${out}` : out;
}

/** Format seconds as MM:SS.mmm (minutes can exceed 59). */
export function formatMS(sec: number): string {
  if (!Number.isFinite(sec)) sec = 0;
  const neg = sec < 0;
  let ms = Math.round(Math.abs(sec) * 1000);
  const m = Math.floor(ms / 60000); ms -= m * 60000;
  const s = Math.floor(ms / 1000); ms -= s * 1000;
  const out = `${pad(m, 2)}:${pad(s, 2)}.${pad(ms, 3)}`;
  return neg ? `-${out}` : out;
}

/** Compact seconds display for cue blocks, e.g. "16.700s". */
export function formatSecShort(sec: number): string {
  return `${(Math.round(sec * 1000) / 1000).toFixed(3)}s`;
}

function pad(n: number, w: number): string {
  return n.toString().padStart(w, '0');
}

/**
 * Parse a user time entry. Accepts plain seconds ("16.7", "16,7"),
 * "MM:SS(.mmm)" and "HH:MM:SS(.mmm)". Returns null when invalid.
 */
export function parseTime(input: string): number | null {
  const t = input.trim().replace(',', '.');
  if (t === '') return null;
  const neg = t.startsWith('-');
  const body = neg ? t.slice(1) : t;
  const parts = body.split(':');
  if (parts.length > 3) return null;
  const nums: number[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const isLast = i === parts.length - 1;
    const re = isLast ? /^\d+(\.\d+)?$|^\.\d+$/ : /^\d+$/;
    if (!re.test(p)) return null;
    nums.push(Number(p));
  }
  let sec = 0;
  if (nums.length === 1) sec = nums[0];
  else if (nums.length === 2) {
    if (nums[1] >= 60) return null;
    sec = nums[0] * 60 + nums[1];
  } else {
    if (nums[1] >= 60 || nums[2] >= 60) return null;
    sec = nums[0] * 3600 + nums[1] * 60 + nums[2];
  }
  if (!Number.isFinite(sec)) return null;
  sec = Math.round(sec * 1000) / 1000;
  return neg ? -sec : sec;
}
