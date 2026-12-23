// Small statistics shared by every subject.

export function quantile(sorted: number[], q: number): number | null {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : null;
}

// The middle value (the upper of two), or null.
export const median = (xs: number[]) => quantile(xs.slice().sort((a, b) => a - b), 0.5);
