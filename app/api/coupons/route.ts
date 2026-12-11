import { NextResponse } from "next/server";
import { findActiveCoupon } from "@/lib/coupons-store";

export const runtime = "nodejs";

/**
 * Kuponkód ellenőrzése a foglalási űrlapon (beküldés előtt mutatja a kedvezményt).
 * Csak azt adja vissza, érvényes-e és hány százalék; a foglaláskor a szerver újra ellenőriz.
 */
export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const code = new URL(request.url).searchParams.get("code");
  try {
    const coupon = await findActiveCoupon(code);
    return NextResponse.json(coupon ? { valid: true, code: coupon.code, percent: coupon.percent } : { valid: false }, { headers });
  } catch (caught) {
    console.error("Coupon check failed.", { name: (caught as Error).name });
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers });
  }
}
