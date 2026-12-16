import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin-session";
import { bookingStore } from "@/lib/booking-store";
import { computeLessonTypes, computeRevenue, type RevenueSlot } from "@/lib/revenue";
import { LESSON_TYPES, type LessonType } from "@/lib/room-config";
import RevenueView from "./RevenueView";

export const metadata: Metadata = { title: "Bevételek | Stúdió bérlés admin" };

/** Az első év, amióta foglalások vannak a rendszerben. */
const FIRST_YEAR = 2026;

type Row = {
  room: string;
  date: string;
  price: number;
  duration_minutes: number;
  studio_requests: { payment_status: string | null; lesson_type: LessonType; customer: { own?: boolean } | null } | null;
};

export default async function RevenuePage({ searchParams }: { searchParams: Promise<{ ev?: string; tipus?: string }> }) {
  await requireAdmin();
  const thisYear = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric" }).format(new Date()));
  const years = Array.from({ length: thisYear + 1 - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);
  const { ev, tipus } = await searchParams;
  const lessonType = (LESSON_TYPES as readonly string[]).includes(tipus ?? "") ? (tipus as LessonType) : null;
  const year = years.includes(Number(ev)) ? Number(ev) : thisYear;

  const slots: RevenueSlot[] = [];
  let loadError = false;
  try {
    // csak a jóváhagyott idősávok (a függő, elutasított, lejárt nem számít); lapozva, mert a Data API 1000 sort ad egyszerre
    for (let offset = 0; ; offset += 1000) {
      const page = await bookingStore<Row[]>(
        `studio_slots?select=room,date,price,duration_minutes,studio_requests!inner(payment_status,lesson_type,customer)&status=eq.approved` +
          `&date=gte.${year}-01-01&date=lte.${year}-12-31&order=date,id&limit=1000&offset=${offset}`,
      );
      for (const row of page) {
        if (row.studio_requests?.customer?.own) continue; // saját óra: nincs bevétel
        slots.push({
          room: row.room, date: row.date, price: Number(row.price) || 0, paid: row.studio_requests?.payment_status === "paid",
          lessonType: row.studio_requests!.lesson_type, hours: (Number(row.duration_minutes) || 0) / 60,
        });
      }
      if (page.length < 1000) break;
    }
  } catch (caught) {
    console.error("[admin] revenue could not be loaded", { message: (caught as Error).message });
    loadError = true;
  }
  return (
    <RevenueView data={computeRevenue(slots, year, lessonType)} byType={computeLessonTypes(slots, year)}
      lessonType={lessonType} years={years} loadError={loadError} />
  );
}
