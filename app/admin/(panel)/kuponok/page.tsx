import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin-session";
import { bookingStore } from "@/lib/booking-store";
import CouponsEditor, { type CouponRow } from "./CouponsEditor";

export const metadata: Metadata = { title: "Kuponok | Stúdió bérlés admin" };

export default async function CouponsPage() {
  await requireAdmin();
  let coupons: CouponRow[] = [];
  let loadError = false;
  try {
    const [rows, used] = await Promise.all([
      bookingStore<Array<Omit<CouponRow, "uses" | "updatedAt" | "updatedBy"> & { updated_at: string | null; updated_by: string | null }>>(
        "coupons?select=id,code,percent,active,note,updated_at,updated_by&order=created_at",
      ),
      // hány foglalásnál használták (a felhasznált kupon nem törölhető, csak kikapcsolható)
      bookingStore<Array<{ coupon_id: string }>>("studio_requests?select=coupon_id&coupon_id=not.is.null&limit=100000"),
    ]);
    const uses = new Map<string, number>();
    for (const r of used) uses.set(r.coupon_id, (uses.get(r.coupon_id) ?? 0) + 1);
    coupons = rows.map(({ updated_at, updated_by, ...c }) => ({
      ...c, uses: uses.get(c.id) ?? 0, updatedAt: updated_at, updatedBy: updated_by,
    }));
  } catch (caught) {
    // pl. még nincs lefuttatva a supabase/2026-12-forgatas-kuponok.sql
    console.error("[admin] coupons could not be loaded", { message: (caught as Error).message });
    loadError = true;
  }
  return <CouponsEditor coupons={coupons} loadError={loadError} />;
}
