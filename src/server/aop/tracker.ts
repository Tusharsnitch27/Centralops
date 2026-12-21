type Cell = { plan: number | null; forecast: number | null; actual: number | null };
type Line = { vals: Record<string, Cell> };

export function tracker(lines: Line[], periods: string[]) {
  let budget: number | null = null, provision: number | null = null, actual: number | null = null;
  let variance: number | null = null, covered = 0, reported = 0, expected = 0;
  for (const line of lines) for (const period of periods) {
    const cell = line.vals[period];
    if (!cell) continue;
    if (cell.plan != null) budget = (budget ?? 0) + cell.plan;
    if (cell.forecast != null) provision = (provision ?? 0) + cell.forecast;
    if (cell.actual != null || cell.plan || cell.forecast) expected++;
    if (cell.actual == null) continue;
    reported++;
    actual = (actual ?? 0) + cell.actual;
    if (cell.plan != null) {
      covered += cell.plan;
      variance = (variance ?? 0) + cell.actual - cell.plan;
    }
  }
  return { budget, provision, actual, variance, reported, expected, covered };
}
