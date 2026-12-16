import { NextResponse } from "next/server";
import { paymentJobsAllowed, runPaymentJobs } from "@/lib/payment-flow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
  Időzített teendők (lejárt fizetési határidő, emlékeztetők, 24 órával a foglalási nap előtti e-mail,
  „még nincs rendezve” e-mail, félbemaradt számla / e-mail). Óránként a cron-job.org hívja (FIZETES.md),
  tartaléknak naponta a Vercel Cron (vercel.json); ezen kívül a foglalóoldal és az admin forgalma is
  elindítja percenként legfeljebb egyszer, így ritka cron mellett is időben lefut.
  Ha a CRON_SECRET be van állítva, csak „Authorization: Bearer <CRON_SECRET>” fejléccel fut.
*/
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  // preview deployon nem fut (ugyanaz az adatbázis, de a preview címével és teszt kulccsal menne ki minden e-mail)
  if (!paymentJobsAllowed()) return NextResponse.json({ skipped: "not production" });
  try {
    return NextResponse.json(await runPaymentJobs());
  } catch (err) {
    console.error("Payment jobs failed.", { message: (err as Error).message });
    return NextResponse.json({ error: "Failed." }, { status: 500 });
  }
}
