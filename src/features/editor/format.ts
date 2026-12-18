export function fmtNum(v: number, digits: number, bipolar: boolean): string {
  const x = Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v
  return (bipolar && x > 0 ? '+' : '') + x.toFixed(digits)
}

export const fmtFor = (min: number, max: number, digits = 0) => (v: number) => fmtNum(v, digits, min < 0 && max > 0)
export const fmtSigned = fmtFor(-100, 100)
