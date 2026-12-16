import Link from "next/link";
import { Card, PageHeader } from "@/components/admin/ui";
import { STUDIOS, type Studio } from "@/lib/payment-settings";
import { MONTH_NAMES, MONTH_SHORT, niceScale, shortAmount, type Amounts, type RevenueYear, type TypeAmount } from "@/lib/revenue";
import { LESSON_NAMES, LESSON_TYPES, type LessonType } from "@/lib/room-config";

/*
  Admin → Bevételek: összesítők, havi oszlopdiagram (havonta Astoria + Opera egymás mellett;
  alul a befizetett, fölötte a még ki nem fizetett rész, a tetején az összesen) és táblázat.
  Szerveroldali, JS nélküli: a túl vékony rétegek összege rámutatva / koppintva (fókusz) látszik.
*/

const currency = new Intl.NumberFormat("hu-HU", { style: "currency", currency: "HUF", maximumFractionDigits: 0 });
const money = (n: number) => currency.format(n);

const STUDIO_LABEL: Record<Studio, string> = { astoria: "Astoria", opera: "Opera" };
/** Helyszínenként egy szín: a befizetett rész telt, a ki nem fizetett ugyanannak halványabb árnyalata. */
const COLORS: Record<Studio, { paid: string; unpaid: string; text: string; unpaidText: string }> = {
  astoria: { paid: "#0e9aa0", unpaid: "#a8e4e7", text: "#ffffff", unpaidText: "#065f63" },
  opera: { paid: "#3b3551", unpaid: "#cfcadf", text: "#ffffff", unpaidText: "#2a2540" },
};

const CHART_HEIGHT = 300;
/** Ennél alacsonyabb rétegre (px) nem írjuk rá az összeget. Csak kétrétegű oszlopnál írjuk a rétegekre (egyébként az a tetején lévő összesen). */
const LABEL_MIN = 18;

const total = (a: Amounts) => a.paid + a.unpaid;

function Swatch({ color }: { color: string }) {
  return <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-[4px]" style={{ background: color }} />;
}

function Bar({ studio, month, amounts, scaleTop }: { studio: Studio; month: number; amounts: Amounts; scaleTop: number }) {
  const c = COLORS[studio];
  const h = (v: number) => (v / scaleTop) * CHART_HEIGHT;
  const sum = total(amounts);
  const label = `${STUDIO_LABEL[studio]}, ${MONTH_NAMES[month - 1]}: befizetett ${money(amounts.paid)}, nincs kifizetve ${money(amounts.unpaid)}, összesen ${money(sum)}`;
  return (
    <div className="group relative flex h-full w-full max-w-[44px] flex-col justify-end outline-none" tabIndex={sum ? 0 : -1} aria-label={label} title={label}>
      {sum > 0 && (
        <span className="mb-1 text-center text-[11px] font-extrabold leading-none text-ink">{shortAmount(sum)}</span>
      )}
      {amounts.unpaid > 0 && (
        <div className="flex items-center justify-center rounded-t-md text-[10px] font-bold leading-none"
          style={{ height: h(amounts.unpaid), background: c.unpaid, color: c.unpaidText, borderRadius: amounts.paid ? "6px 6px 0 0" : 6 }}>
          {amounts.paid > 0 && h(amounts.unpaid) >= LABEL_MIN && shortAmount(amounts.unpaid)}
        </div>
      )}
      {amounts.paid > 0 && (
        <div className="flex items-center justify-center text-[10px] font-bold leading-none"
          style={{ height: h(amounts.paid), background: c.paid, color: c.text, borderRadius: amounts.unpaid ? "0 0 6px 6px" : 6 }}>
          {amounts.unpaid > 0 && h(amounts.paid) >= LABEL_MIN && shortAmount(amounts.paid)}
        </div>
      )}
      {/* részletek rámutatva / koppintva */}
      {sum > 0 && (
        <div role="tooltip" className={`pointer-events-none absolute top-0 z-20 hidden w-52 ${month >= 10 ? "right-0" : month <= 2 ? "left-0" : "left-1/2 -translate-x-1/2"} rounded-xl bg-ink p-3 text-left text-xs text-white shadow-xl group-hover:block group-focus:block`}>
          <p className="mb-1.5 font-extrabold">{STUDIO_LABEL[studio]} · {MONTH_NAMES[month - 1]}</p>
          <p className="flex justify-between gap-2"><span className="text-white/70">Befizetett</span><span className="font-bold">{money(amounts.paid)}</span></p>
          <p className="flex justify-between gap-2"><span className="text-white/70">Nincs kifizetve</span><span className="font-bold">{money(amounts.unpaid)}</span></p>
          <p className="mt-1 flex justify-between gap-2 border-t border-white/20 pt-1"><span className="text-white/70">Összesen</span><span className="font-bold">{money(sum)}</span></p>
        </div>
      )}
    </div>
  );
}

function RevenueChart({ data }: { data: RevenueYear }) {
  const max = Math.max(0, ...data.months.flatMap((m) => STUDIOS.map((s) => total(m.studios[s]))));
  const { top, step } = niceScale(max);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-x-6 gap-y-2 text-xs font-semibold text-slate-600">
        {STUDIOS.map((s) => (
          <span key={s} className="flex items-center gap-3">
            <span className="font-extrabold text-ink">{STUDIO_LABEL[s]}</span>
            <span className="flex items-center gap-1.5"><Swatch color={COLORS[s].paid} />befizetett</span>
            <span className="flex items-center gap-1.5"><Swatch color={COLORS[s].unpaid} />nincs kifizetve</span>
          </span>
        ))}
      </div>
      <div className="-mx-2 overflow-x-auto px-2 pb-2 pt-10">
        <div className="flex min-w-[760px]">
          {/* tengely */}
          <div className="relative mr-2 w-10 shrink-0" style={{ height: CHART_HEIGHT }}>
            {ticks.map((t) => (
              <span key={t} className="absolute right-0 translate-y-1/2 text-[10px] font-semibold text-slate-400" style={{ bottom: (t / top) * CHART_HEIGHT }}>
                {shortAmount(t)}
              </span>
            ))}
          </div>
          <div className="relative flex-1">
            {/* rácsvonalak */}
            <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height: CHART_HEIGHT }}>
              {ticks.map((t) => (
                <div key={t} className={`absolute inset-x-0 border-t ${t === 0 ? "border-slate-300" : "border-dashed border-slate-200"}`} style={{ bottom: (t / top) * CHART_HEIGHT }} />
              ))}
            </div>
            <div className="relative grid grid-cols-12 gap-1.5">
              {data.months.map((m) => (
                <div key={m.month} className="flex flex-col items-center">
                  <div className="flex w-full items-end justify-center gap-1" style={{ height: CHART_HEIGHT }}>
                    {STUDIOS.map((s) => (
                      <Bar key={s} studio={s} month={m.month} amounts={m.studios[s]} scaleTop={top} />
                    ))}
                  </div>
                  <span className="mt-2 text-[11px] font-bold text-slate-500">{MONTH_SHORT[m.month - 1]}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const hoursFmt = new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 1 });

/** Óratípusonként a bevétel (sáv + Ft), a foglalt órák és a helyszín bevételének %-a — az év egészére. */
function LessonTypes({ byType, selected }: { byType: Record<Studio, Record<LessonType, TypeAmount>>; selected: LessonType | null }) {
  return (
    <div className="grid gap-6 md:grid-cols-2 md:gap-8">
      {STUDIOS.map((studio) => {
        const c = COLORS[studio];
        const rows = LESSON_TYPES.map((t) => ({ type: t, ...byType[studio][t] }));
        const sum = rows.reduce((a, r) => a + r.amount, 0);
        const max = Math.max(1, ...rows.map((r) => r.amount));
        return (
          <div key={studio}>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-slate-500">
              <Swatch color={c.paid} />{STUDIO_LABEL[studio]}
            </h3>
            <ul className="space-y-3">
              {rows.map((r) => {
                const empty = !r.amount && !r.hours;
                const active = selected === r.type;
                return (
                  <li key={r.type} className={`rounded-xl px-3 py-2.5 ${active ? "bg-md-pale ring-2 ring-md-teal/40" : ""}`}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-bold text-ink">{LESSON_NAMES[r.type]}</span>
                      {empty ? <span className="text-slate-400">–</span> : (
                        <span className="flex flex-col items-end text-right tabular-nums sm:flex-row sm:items-baseline sm:gap-2">
                          <span className="whitespace-nowrap font-extrabold text-ink">{money(r.amount)}</span>
                          <span className="whitespace-nowrap text-xs font-semibold text-slate-500">
                            {hoursFmt.format(r.hours)} óra · {sum ? Math.round((r.amount / sum) * 100) : 0}%
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                      <div className="h-full rounded-full" style={{ width: `${(r.amount / max) * 100}%`, background: c.paid }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function SummaryCard({ studio, amounts, note = "" }: { studio: Studio; amounts: Amounts; note?: string }) {
  const c = COLORS[studio];
  const sum = total(amounts);
  const paidPct = sum ? Math.round((amounts.paid / sum) * 100) : 0;
  return (
    <section className="rounded-[1.75rem] bg-white p-5 shadow-[0_10px_30px_-18px_rgba(20,19,22,0.35)] md:p-6">
      <div className="flex items-center gap-2">
        <Swatch color={c.paid} />
        <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-500">{STUDIO_LABEL[studio]}</h2>
      </div>
      <p className="mt-3 text-3xl font-black text-ink">{money(sum)}</p>
      <p className="text-xs font-semibold text-slate-500">összesen (lefoglalt){note}</p>
      <div className="mt-4 flex h-2.5 overflow-hidden rounded-full" style={{ background: c.unpaid }} aria-hidden>
        <div style={{ width: `${paidPct}%`, background: c.paid }} />
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <div><dt className="flex items-center gap-1.5 text-xs font-semibold text-slate-500"><Swatch color={c.paid} />Befizetett</dt><dd className="mt-0.5 font-extrabold">{money(amounts.paid)}</dd></div>
        <div><dt className="flex items-center gap-1.5 text-xs font-semibold text-slate-500"><Swatch color={c.unpaid} />Nincs kifizetve</dt><dd className="mt-0.5 font-extrabold">{money(amounts.unpaid)}</dd></div>
      </dl>
    </section>
  );
}

export default function RevenueView({ data, byType, lessonType = null, years, basePath = "/admin/bevetelek", loadError = false }: {
  data: RevenueYear;
  byType: Record<Studio, Record<LessonType, TypeAmount>>;
  /** A szűrő: csak ez az óratípus (null = mind). */
  lessonType?: LessonType | null;
  years: number[];
  basePath?: string;
  loadError?: boolean;
}) {
  const grand = STUDIOS.reduce((sum, s) => sum + total(data.totals[s]), 0);
  const href = (year: number, type: LessonType | null) => `${basePath}?ev=${year}${type ? `&tipus=${type}` : ""}`;
  const typeLabel = lessonType ? ` · ${LESSON_NAMES[lessonType]}` : "";
  const pill = (active: boolean) => `whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-extrabold ${active ? "bg-ink text-white" : "text-slate-500 hover:text-ink"}`;
  return (
    <div className="pb-12">
      <PageHeader
        title="Bevételek"
        description="A jóváhagyott foglalások értéke helyszínenként, a foglalás napjának hónapjában (bruttó). Nem számít bele a jóváhagyásra váró, az elutasított, a lejárt foglalás és a saját óra."
      >
        <nav aria-label="Év" className="flex rounded-xl bg-white p-1 shadow-sm">
          {years.map((y) => (
            <Link key={y} href={href(y, lessonType)} aria-current={y === data.year ? "page" : undefined} className={pill(y === data.year)}>
              {y}
            </Link>
          ))}
        </nav>
      </PageHeader>
      <nav aria-label="Óratípus szűrő" className="-mt-3 mb-6 flex max-w-full overflow-x-auto">
        <div className="flex rounded-xl bg-white p-1 shadow-sm">
          <Link href={href(data.year, null)} aria-current={!lessonType ? "page" : undefined} className={pill(!lessonType)}>Minden óratípus</Link>
          {LESSON_TYPES.map((t) => (
            <Link key={t} href={href(data.year, t)} aria-current={lessonType === t ? "page" : undefined} className={pill(lessonType === t)}>
              {LESSON_NAMES[t]}
            </Link>
          ))}
        </div>
      </nav>
      {loadError && (
        <p className="mb-6 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
          A foglalásokat most nem sikerült betölteni. Frissítsd az oldalt; ha nem javul, nézd meg a Vercel naplóját.
        </p>
      )}
      <div className="grid gap-5 md:grid-cols-2">
        {STUDIOS.map((s) => <SummaryCard key={s} studio={s} amounts={data.totals[s]} note={lessonType ? ` · ${LESSON_NAMES[lessonType].toLowerCase()}` : ""} />)}
      </div>
      <Card title={`Havi bontás – ${data.year}${typeLabel}`} description={`Együtt összesen: ${money(grand)}. Az oszlopra mutatva (telefonon koppintva) látszanak a pontos összegek.`} className="mt-6">
        <RevenueChart data={data} />
      </Card>
      <Card title={`Óratípusok – ${data.year}`} description="A lefoglalt bevétel és a foglalt órák óratípusonként, az év egészére (a szűrőtől függetlenül). A kuponos ingyenes foglalások 0 Ft-tal, de az óráikkal számítanak." className="mt-6">
        <LessonTypes byType={byType} selected={lessonType} />
      </Card>
      <Card title={`Táblázat${typeLabel}`} className="mt-6">
        <div className="-mx-2 overflow-x-auto px-2">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left text-xs font-extrabold uppercase tracking-wider text-slate-500">
                <th rowSpan={2} className="pb-2 pr-3 align-bottom">Hónap</th>
                {STUDIOS.map((s) => (
                  <th key={s} colSpan={3} className="border-b border-slate-200 pb-2 text-center">
                    <span className="inline-flex items-center gap-1.5"><Swatch color={COLORS[s].paid} />{STUDIO_LABEL[s]}</span>
                  </th>
                ))}
              </tr>
              <tr className="text-right text-[11px] font-bold text-slate-400">
                {STUDIOS.map((s) => (
                  [<th key={`${s}p`} className="py-2 pl-3">Befizetett</th>,
                    <th key={`${s}u`} className="py-2 pl-3">Nincs kifizetve</th>,
                    <th key={`${s}t`} className="py-2 pl-3 pr-1 text-ink">Összesen</th>]
                ))}
              </tr>
            </thead>
            <tbody>
              {data.months.map((m) => (
                <tr key={m.month} className="border-t border-slate-100 text-right tabular-nums">
                  <td className="py-2 pr-3 text-left font-bold capitalize text-ink">{MONTH_NAMES[m.month - 1]}</td>
                  {STUDIOS.map((s) => {
                    const a = m.studios[s];
                    return [
                      <td key={`${s}p`} className="py-2 pl-3">{a.paid ? money(a.paid) : "–"}</td>,
                      <td key={`${s}u`} className={`py-2 pl-3 ${a.unpaid ? "font-semibold text-amber-700" : ""}`}>{a.unpaid ? money(a.unpaid) : "–"}</td>,
                      <td key={`${s}t`} className="py-2 pl-3 pr-1 font-extrabold text-ink">{total(a) ? money(total(a)) : "–"}</td>,
                    ];
                  })}
                </tr>
              ))}
              <tr className="border-t-2 border-ink text-right font-extrabold tabular-nums text-ink">
                <td className="py-3 pr-3 text-left">Év összesen</td>
                {STUDIOS.map((s) => [
                  <td key={`${s}p`} className="py-3 pl-3">{money(data.totals[s].paid)}</td>,
                  <td key={`${s}u`} className="py-3 pl-3 text-amber-700">{money(data.totals[s].unpaid)}</td>,
                  <td key={`${s}t`} className="py-3 pl-3 pr-1">{money(total(data.totals[s]))}</td>,
                ])}
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
