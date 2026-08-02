/**
 * VND is always an integer number of đồng. Never use float arithmetic on money.
 * The brand is a compile-time hint only; at runtime a Vnd is a plain number.
 */
export type Vnd = number & { readonly __brand: "Vnd" };

export function vnd(value: number): Vnd {
  if (!Number.isInteger(value)) {
    throw new Error(`Vnd must be an integer, received ${value}`);
  }
  return value as Vnd;
}

/**
 * Split `total` across `weights`, guaranteeing sum(result) === total exactly.
 * The rounding remainder is distributed to the entries with the largest
 * fractional parts (largest remainder method).
 */
export function allocate(total: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const sumW = weights.reduce((a, b) => a + b, 0);
  if (sumW <= 0) {
    // No positive weight to allocate against: everything to the first slot.
    const result = weights.map(() => 0);
    result[0] = total;
    return result;
  }

  const raw = weights.map((w) => (total * w) / sumW);
  const floored = raw.map(Math.floor);
  let remainder = total - floored.reduce((a, b) => a + b, 0);

  const order = raw
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);

  const result = [...floored];
  for (let k = 0; remainder > 0 && order.length > 0; k++, remainder--) {
    const target = order[k % order.length]!.i;
    result[target] = (result[target] ?? 0) + 1;
  }
  return result;
}
