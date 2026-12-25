import type { T } from "@/i18n";
import { cellNumber, chartValues, type Figure } from "@/lib/exams";

/** The figures of a Writing Task 1: a table, or a simple bar or line chart with its numbers underneath. */
const COLORS = ["#257de0", "#f47230", "#00b894"];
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

export function TaskFigure({ figure: f, t }: { figure: Figure; t: T }) {
  const values = chartValues(f);
  const names = f.columns.slice(1);
  return (
    <figure className="my-3 space-y-2 rounded-[10px] border border-[#E5E1DA] bg-white p-3 text-[#17211D]">
      {(f.title || f.unit) && <figcaption className="text-[13px] font-semibold">{f.title}{f.unit && <span className="font-normal text-[#5F6B66]">{f.title ? " · " : ""}{f.unit}</span>}</figcaption>}
      {values ? <>
        {(names.length > 1 || !f.title) && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
            {names.map((n, i) => <li key={i} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: COLORS[i] }} aria-hidden />{n}</li>)}
          </ul>
        )}
        <Chart f={f} values={values} />
        <details className="text-[12.5px]"><summary className="cursor-pointer text-[#5F6B66]">{t("Show the numbers")}</summary><div className="mt-2"><Table f={f} /></div></details>
      </> : <Table f={f} />}
    </figure>
  );
}
