/**
 * The one clock research and slot-upgrade timers show.
 *
 * A day or more (24 h after rounding) reads rounded whole days ("1 d" for 25 h,
 * "13 d" for 310 h); an hour up to 23 h reads rounded whole hours ("1 h" for
 * 1 h 20 min, "23 h" for 23 h) so long timers stay calm without ticking seconds
 * or looking like MM:SS. Under an hour it reads MM:SS ("12:30", "00:45", "00:00").
 * Negative and non-finite values read "00:00".
 */
export function formatTimer(seconds: number) {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  if (total < 3_600) return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
  const hours = Math.round(total / 3_600);
  if (hours >= 24) return `${Math.round(total / 86_400)} d`;
  return `${hours} h`;
}

/**
 * formatTimer for a countdown in milliseconds. Partial seconds round up, so a
 * countdown never reads "00:00" while time is still left.
 */
export function formatTimerMs(milliseconds: number) {
  return formatTimer(Math.ceil(milliseconds / 1_000));
}

const pad = (value: number) => String(value).padStart(2, "0");
