import { STUDIOS, studioOf, type Studio } from "./payment-settings.ts";
import { LESSON_TYPES, type LessonType } from "./room-config.ts";

/*
  Bevételek (admin → Bevételek): a jóváhagyott foglalások értéke helyszínenként (Astoria / Opera),
  havonta — mindig a FOGLALÁS NAPJÁNAK hónapjában.
    befizetett        — a foglalás ki van fizetve (online, kézzel jelölve, vagy 100%-os kuponnal 0 Ft)
    nincs kifizetve   — jóváhagyott, de még nincs kifizetve
  Nem számít bele: jóváhagyásra váró / elutasított / lejárt idősáv, saját óra. Minden összeg bruttó.
*/

export interface RevenueSlot {
  room: string;
  /** YYYY-MM-DD */
  date: string;
  price: number;
  paid: boolean;
  lessonType: LessonType;
  /** Az idősáv hossza órában. */
  hours: number;
}

export interface Amounts {
  paid: number;
  unpaid: number;
}

export interface RevenueMonth {
  /** 1–12 */
  month: number;
  studios: Record<Studio, Amounts>;
}

export interface RevenueYear {
  year: number;
  months: RevenueMonth[];
  totals: Record<Studio, Amounts>;
}

const empty = (): Record<Studio, Amounts> =>
  Object.fromEntries(STUDIOS.map((s) => [s, { paid: 0, unpaid: 0 }])) as Record<Studio, Amounts>;

/** A foglalás napjának éve egyezik-e. */
const inYear = (slot: RevenueSlot, year: number) => Number(slot.date.slice(0, 4)) === year;

/** Havi bevétel; `lessonType` megadásával csak az az óratípus (a szűrő). */
export function computeRevenue(slots: RevenueSlot[], year: number, lessonType: LessonType | null = null): RevenueYear {
  const months: RevenueMonth[] = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, studios: empty() }));
  const totals = empty();
  for (const slot of slots) {
    if (!inYear(slot, year)) continue;
    if (lessonType && slot.lessonType !== lessonType) continue;
    const month = Number(slot.date.slice(5, 7));
    if (!(month >= 1 && month <= 12)) continue;
    const price = Number(slot.price) || 0;
    const studio = studioOf(slot.room);
    const key = slot.paid ? "paid" : "unpaid";
    months[month - 1].studios[studio][key] += price;
    totals[studio][key] += price;
  }
  return { year, months, totals };
}

export interface TypeAmount {
  amount: number;
  hours: number;
}

/** Óratípusonként a lefoglalt bevétel és a foglalt órák, helyszínenként, az év egészére. */
export function computeLessonTypes(slots: RevenueSlot[], year: number): Record<Studio, Record<LessonType, TypeAmount>> {
  const result = Object.fromEntries(STUDIOS.map((s) => [
    s, Object.fromEntries(LESSON_TYPES.map((t) => [t, { amount: 0, hours: 0 }])),
  ])) as Record<Studio, Record<LessonType, TypeAmount>>;
  for (const slot of slots) {
    if (!inYear(slot, year)) continue;
    const bucket = result[studioOf(slot.room)][slot.lessonType];
    if (!bucket) continue;
    bucket.amount += Number(slot.price) || 0;
    bucket.hours += Number(slot.hours) || 0;
  }
  return result;
}

export const MONTH_NAMES = ["január", "február", "március", "április", "május", "június", "július", "augusztus", "szeptember", "október", "november", "december"];
export const MONTH_SHORT = ["jan.", "febr.", "márc.", "ápr.", "máj.", "jún.", "júl.", "aug.", "szept.", "okt.", "nov.", "dec."];

/** Rövid összeg a diagramra: 850, 12e, 1,2M (e = ezer Ft). */
export function shortAmount(value: number): string {
  if (value >= 1_000_000) return `${(Math.round(value / 100_000) / 10).toString().replace(".", ",")}M`;
  if (value >= 1000) return `${Math.round(value / 1000)}e`;
  return String(Math.round(value));
}

/** „Kerek” skála a diagramhoz: legfeljebb 5 osztás, 1 / 2 / 2,5 / 5 × 10ⁿ lépéssel. */
export function niceScale(max: number): { top: number; step: number } {
  if (max <= 0) return { top: 100_000, step: 25_000 };
  const rough = max / 5;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ?? 10 * magnitude;
  return { top: Math.max(1, Math.ceil(max / step)) * step, step };
}
