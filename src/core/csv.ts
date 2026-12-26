/** CSV für deutsches Excel: Semikolon, Dezimalkomma, BOM. Textfelder, die Excel als Formel läse, werden entschärft. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    if (v == null) return ''
    let s = String(v)
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^-?\d+(,\d+)?$/.test(s)) s = "'" + s
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return '\uFEFF' + rows.map(r => r.map(cell).join(';')).join('\r\n')
}
export const csvNum = (v: { toFixed(n: number): string } | null | undefined, digits = 2) => (v == null ? '' : v.toFixed(digits).replace('.', ','))
