import type { T } from "@/i18n";
import { cellNumber, chartValues, type Figure } from "@/lib/exams";

/** A table, a simple bar, line or pie chart with its numbers underneath, or the steps of a process. */
const COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"];
const W = 560, H = 260, L = 46, R = 12, TOP = 12, B = 34;

/** A round axis top and step just above the highest value. */
function axis(max: number) {
  const raw = (max || 1) / 4, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw)!;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 || 2 }, (_, i) => Number((i * step).toPrecision(6)));
}

function Table({ f }: { f: Figure }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13px]">
        <thead><tr>{f.columns.map((c, i) => <th key={i} scope="col" className={`border border-[#D5D0C8] bg-[#F3F0EA] px-2.5 py-1.5 font-semibold ${i ? "text-right" : "text-left"}`}>{c}</th>)}</tr></thead>
        <tbody>
          {f.rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => j === 0
              ? <th key={j} scope="row" className="border border-[#D5D0C8] px-2.5 py-1.5 text-left font-medium">{c}</th>
              : <td key={j} className={`border border-[#D5D0C8] px-2.5 py-1.5 tabular-nums ${cellNumber(c) != null ? "text-right" : ""}`}>{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Chart({ f, values }: { f: Figure; values: number[][] }) {
  const ticks = axis(Math.max(...values.flat())), top = ticks[ticks.length - 1];
  const names = f.columns.slice(1);
  const y = (v: number) => TOP + (H - TOP - B) * (1 - v / top);
  const band = (W - L - R) / f.rows.length;
  const x = (i: number) => L + band * (i + 0.5);
  const bar = Math.min(28, (band * 0.72 - 2 * (names.length - 1)) / names.length);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={f.title || names.join(", ")}>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v ? "#E5E1DA" : "#A9A49B"} strokeWidth={1} />
          <text x={L - 6} y={y(v) + 3.5} textAnchor="end" fontSize={11} fill="#5F6B66">{v.toLocaleString("en-US")}</text>
        </g>
      ))}
      {f.rows.map((r, i) => <text key={i} x={x(i)} y={H - B + 16} textAnchor="middle" fontSize={11} fill="#3B4A42">{r[0].length > Math.max(6, band / 6) ? `${r[0].slice(0, Math.max(5, Math.floor(band / 6) - 1))}…` : r[0]}<title>{r[0]}</title></text>)}
      {names.map((n, s) => f.chart === "bar"
        ? values.map((r, i) => {
            const h = y(0) - y(r[s]), left = x(i) - (names.length * bar + (names.length - 1) * 2) / 2 + s * (bar + 2), c = Math.min(4, h, bar / 2);
            return <path key={i} fill={COLORS[s]} d={`M${left} ${y(0)}v${-(h - c)}q0 ${-c} ${c} ${-c}h${bar - 2 * c}q${c} 0 ${c} ${c}v${h - c}z`}><title>{`${n}, ${f.rows[i][0]}: ${f.rows[i][s + 1]}`}</title></path>;
          })
        : (
          <g key={n}>
            <polyline fill="none" stroke={COLORS[s]} strokeWidth={2} strokeLinejoin="round" points={values.map((r, i) => `${x(i)},${y(r[s])}`).join(" ")} />
            {values.map((r, i) => <circle key={i} cx={x(i)} cy={y(r[s])} r={4.5} fill={COLORS[s]} stroke="#fff" strokeWidth={2}><title>{`${n}, ${f.rows[i][0]}: ${f.rows[i][s + 1]}`}</title></circle>)}
          </g>
        ))}
    </svg>
  );
}

/** One pie per data column, the rows as slices in the same colours. Every slice carries its number. */
function Pies({ f, values }: { f: Figure; values: number[][] }) {
  const names = f.columns.slice(1);
  return (
    <div className="flex flex-wrap justify-center gap-x-6 gap-y-3">
      {names.map((n, s) => {
        const total = values.reduce((a, r) => a + r[s], 0);
        const at = (turn: number, r: number) => `${(100 + r * Math.sin(2 * Math.PI * turn)).toFixed(2)} ${(100 - r * Math.cos(2 * Math.PI * turn)).toFixed(2)}`;
        const from = values.map((_, i) => values.slice(0, i).reduce((a, r) => a + r[s], 0) / total);
        return (
          <figure key={n} className="w-[210px]">
            <svg viewBox="0 0 200 200" className="w-full" role="img" aria-label={`${n}: ${f.rows.map((r) => `${r[0]} ${r[s + 1]}`).join(", ")}`}>
              {values.map((r, i) => {
                const share = r[s] / total, a = from[i], b = a + share;
                if (!share) return null;
                return (
                  <g key={i}>
                    {share > 0.9999 ? <circle cx={100} cy={100} r={72} fill={COLORS[i]} />
                      : <path d={`M100 100L${at(a, 72)}A72 72 0 ${share > 0.5 ? 1 : 0} 1 ${at(b, 72)}Z`} fill={COLORS[i]} stroke="#fff" strokeWidth={2} strokeLinejoin="round" />}
                    {share >= 0.03 && <text x={at((a + b) / 2, 86).split(" ")[0]} y={at((a + b) / 2, 86).split(" ")[1]} dy={4} textAnchor="middle" fontSize={11} fill="#3B4A42">{f.rows[i][s + 1]}</text>}
                    <title>{`${n}, ${f.rows[i][0]}: ${f.rows[i][s + 1]}`}</title>
                  </g>
                );
              })}
            </svg>
            {names.length > 1 && <figcaption className="text-center text-[12.5px] font-medium">{n}</figcaption>}
          </figure>
        );
      })}
    </div>
  );
}

function Steps({ f }: { f: Figure }) {
  return (
    <ol className="space-y-1.5">
      {f.rows.map((r, i) => (
        <li key={i}>
          {i > 0 && <span aria-hidden className="mb-1.5 ml-3.5 block text-[14px] leading-none text-[#5F6B66]">↓</span>}
          <div className="flex gap-3 rounded-[9px] border border-[#D5D0C8] bg-[#F3F0EA]/60 px-3 py-2 text-[13px]"><span className="shrink-0 font-semibold">{r[0]}</span><span className="min-w-0 break-words">{r[1]}</span></div>
        </li>
      ))}
    </ol>
  );
}

export function TaskFigure({ figure: f, t }: { figure: Figure; t: T }) {
  const values = chartValues(f);
  const names = f.columns.slice(1), pie = f.chart === "pie";
  const legend = pie ? f.rows.map((r) => r[0]) : names;
  return (
    <figure className="my-3 space-y-2 rounded-[10px] border border-[#E5E1DA] bg-white p-3 text-[#17211D]">
      {(f.title || f.unit) && <figcaption className="text-[13px] font-semibold">{f.title}{f.unit && <span className="font-normal text-[#5F6B66]">{f.title ? " · " : ""}{f.unit}</span>}</figcaption>}
      {f.chart === "process" ? <Steps f={f} /> : values ? <>
        {(pie || names.length > 1 || !f.title) && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
            {legend.map((n, i) => <li key={i} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: COLORS[i] }} aria-hidden />{n}</li>)}
          </ul>
        )}
        {pie ? <Pies f={f} values={values} /> : <Chart f={f} values={values} />}
        <details className="text-[12.5px]"><summary className="cursor-pointer text-[#5F6B66]">{t("Show the numbers")}</summary><div className="mt-2"><Table f={f} /></div></details>
      </> : <Table f={f} />}
    </figure>
  );
}
