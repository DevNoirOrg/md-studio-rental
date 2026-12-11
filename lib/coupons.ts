/*
  Kuponok (admin → Kuponok): %-os kedvezmény a foglalás árából.
  - A kód kis- és nagybetűtől függetlenül működik (nagybetűsen tároljuk).
  - Egy kód több foglalásnál is felhasználható; foglalásonként egy kód.
  - A kedvezmény idősávonként, egész forintra kerekítve vonódik le; a 100%-os kupon ingyenes
    foglalást ad (nincs fizetés és számla — lásd lib/payment-flow.ts).
  Kliens, szerver és tesztek is használják (nincs szerveroldali függősége).
*/

export interface Coupon {
  id: string;
  code: string;
  percent: number;
  active: boolean;
  note: string;
}

/** A foglaláshoz alkalmazott kupon (a foglalás pillanatában érvényes kód és százalék). */
export interface AppliedCoupon {
  id: string;
  code: string;
  percent: number;
}

export const COUPON_CODE_PATTERN = /^[A-Z0-9_-]{3,32}$/;

/** A beírt kód egységes alakja: szóközök nélkül, nagybetűvel. */
export function normalizeCouponCode(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, "").toUpperCase() : "";
}

export function isCouponCode(value: string): boolean {
  return COUPON_CODE_PATTERN.test(value);
}

/** Az ár a kedvezmény után (egész forintra kerekítve; 100% → 0). */
export function discountedPrice(price: number, percent: number | null | undefined): number {
  if (!percent) return price;
  const p = Math.min(100, Math.max(0, percent));
  return Math.round((price * (100 - p)) / 100);
}
