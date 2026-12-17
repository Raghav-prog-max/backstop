export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
export const signed = (x: number, digits = 1) => `${x > 0 ? "+" : ""}${x.toFixed(digits)}`;
export const n = (x: number) => x.toLocaleString("en-IN");
/** Paise in Indian short form — ₹6.61 Cr, ₹31.04 L — for tiles where the full figure
 *  does not fit; the exact amount goes in a tooltip beside it. */
export const inr = (paise: number) => {
  const r = paise / 100;
  const a = Math.abs(r);
  if (a >= 1e7) return `₹${(r / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `₹${(r / 1e5).toFixed(2)} L`;
  return `₹${Math.round(r).toLocaleString("en-IN")}`;
};
