// Plain words for the rough colour check. Pure and browser-safe (no image library), so screens can use it.
export function colorVerdict(d: number | null): "close" | "check" | "shifted" | "unknown" {
  if (d == null) return "unknown";
  if (d < 10) return "close";
  if (d < 20) return "check";
  return "shifted";
}
