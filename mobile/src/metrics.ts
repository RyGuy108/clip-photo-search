export type TimingSummary = {
  samples: number;
  meanMs: number | null;
  p95Ms: number | null;
};

export function timingSummary(values: number[]): TimingSummary {
  if (values.length === 0) return { samples: 0, meanMs: null, p95Ms: null };
  const sorted = [...values].sort((left, right) => left - right);
  const mean = sorted.reduce((total, value) => total + value, 0) / sorted.length;
  const p95Index = Math.max(0, Math.ceil(sorted.length * 0.95) - 1);
  return {
    samples: sorted.length,
    meanMs: rounded(mean),
    p95Ms: rounded(sorted[p95Index] ?? mean),
  };
}

function rounded(value: number): number {
  return Math.round(value * 10) / 10;
}
