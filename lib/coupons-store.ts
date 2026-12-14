import { bookingStore } from "./booking-store.ts";
import { isCouponCode, normalizeCouponCode, type AppliedCoupon, type Coupon } from "./coupons.ts";

/*
  Kuponok az adatbázisban (rental.coupons) — csak szerveren.
*/

/** Az aktív kupon a kód alapján (kis-/nagybetű mindegy); null, ha nincs ilyen vagy ki van kapcsolva. */
export async function findActiveCoupon(rawCode: unknown): Promise<AppliedCoupon | null> {
  const code = normalizeCouponCode(rawCode);
  if (!isCouponCode(code)) return null;
  const rows = await bookingStore<Array<Pick<Coupon, "id" | "code" | "percent">>>(
    `coupons?select=id,code,percent&code=eq.${encodeURIComponent(code)}&active=is.true&limit=1`,
  );
  return rows?.[0] ?? null;
}

/**
 * A foglaláshoz beküldött kód feloldása: üres → nincs kupon; érvénytelen / kikapcsolt → hiba.
 * Az adatbázis hibája kivételt dob (a hívó 503-at ad).
 */
export async function couponFromInput(input: unknown): Promise<{ coupon: AppliedCoupon | null; invalid: boolean }> {
  const raw = (input as { couponCode?: unknown } | null)?.couponCode;
  if (raw === undefined || raw === null || normalizeCouponCode(raw) === "") return { coupon: null, invalid: false };
  const coupon = await findActiveCoupon(raw);
  return { coupon, invalid: !coupon };
}
