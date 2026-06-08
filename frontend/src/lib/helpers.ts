/** Format a money amount like 12500 -> "$12,500". */
export function money(value: number | string | null | undefined): string {
  const n = typeof value === "string" ? parseFloat(value) : value ?? 0;
  if (Number.isNaN(n)) return "$0";
  return "$" + Math.round(n).toLocaleString("en-US");
}

/** Format an ISO date -> "Jun 7, 2026". */
export function prettyDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Derive two-letter initials from a player's name or username. */
export function initials(name: string | null | undefined, fallback = ""): string {
  const source = (name ?? "").trim() || fallback.trim();
  if (!source) return "?";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Pick a stable, muted accent class for an avatar from a numeric id. */
const AVATAR_BG = [
  "bg-slate-100 text-slate-700",
  "bg-zinc-100 text-zinc-700",
  "bg-stone-100 text-stone-700",
  "bg-neutral-100 text-neutral-700",
];
export function avatarFor(id: number) {
  return { bg: AVATAR_BG[id % AVATAR_BG.length] };
}

/** Correct-answer percentage from a list of attempts. */
export function accuracy(
  attempts: { is_correct: boolean }[] | undefined
): number | null {
  if (!attempts || attempts.length === 0) return null;
  const correct = attempts.filter((a) => a.is_correct).length;
  return Math.round((correct / attempts.length) * 100);
}
