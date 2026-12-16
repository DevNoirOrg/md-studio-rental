import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { discountedPrice, isCouponCode, normalizeCouponCode } from "../lib/coupons.ts";
import { validateBooking } from "../lib/studio-booking.ts";
import { defaultRoomsConfig, roomAllows } from "../lib/room-config.ts";
import { decisionEmail } from "../lib/customer-emails.ts";

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") return nextResolve("next/server.js", context);
    return nextResolve(specifier, context);
  },
});
const { notifyDecisionIfComplete, startAdminBookingFlow, isFreeBooking } = await import("../lib/payment-flow.ts");
hooks.deregister();

const customer = { name: "Tanár Teri", email: "teri@example.hu", phone: "+36301234567" };
const now = new Date("2099-01-01T10:00:00Z");

test("kuponkód: kis-/nagybetű és szóköz mindegy; kedvezmény egész forintra kerekítve", () => {
  assert.equal(normalizeCouponCode(" tanar 50 "), "TANAR50");
  assert.ok(isCouponCode("TANAR-100_A"));
  assert.ok(!isCouponCode("AB") && !isCouponCode("ÉKEZET") && !isCouponCode("A".repeat(33)));
  assert.equal(discountedPrice(4500, 50), 2250);
  assert.equal(discountedPrice(3333, 50), 1667);
  assert.equal(discountedPrice(20000, 100), 0);
  assert.equal(discountedPrice(20000, null), 20000);
});

test("forgatás: csak az Astoria termekben, 20 000 Ft / óra; kuponnal kedvezményes", () => {
  for (const [room] of Object.entries(defaultRoomsConfig)) {
    assert.equal(roomAllows(defaultRoomsConfig, room, "forgatas"), room.startsWith("Astoria"), room);
  }
  const slot = { room: "Astoria - Kis Terem", date: "2099-01-05", hour: 10, durationMinutes: 90 };
  const full = validateBooking({ lessonType: "forgatas", customer, slots: [slot] }, now);
  assert.equal(full.booking?.total, 30000);
  assert.equal(full.booking?.coupon, null);
  const half = validateBooking({ lessonType: "forgatas", customer, slots: [slot] }, now, defaultRoomsConfig,
    { id: "c1", code: "TANAR50", percent: 50 });
  assert.deepEqual([half.booking?.total, half.booking?.fullTotal, half.booking?.slots[0].price], [15000, 30000, 15000]);
  const opera = validateBooking({ lessonType: "forgatas", customer, slots: [{ ...slot, room: "Opera - Nagy Terem" }] }, now);
  assert.ok(opera.error);
});

test("ingyenes (100%-os kupon) jóváhagyó e-mail: nincs fizetési link, a bejutási infók 24 órával előtte", () => {
  const slots = [{ roomLabel: "Astoria · Nagy Terem", date: "2099-01-05", hour: 10, durationMinutes: 60, price: 0 }];
  const hu = decisionEmail({ locale: "hu", name: "Teri", approved: slots, rejected: [], paymentUrl: null, due: null, free: true });
  assert.ok(hu.text.includes("kuponnal ingyenes"));
  assert.ok(!hu.text.includes("A fizetés részleteiről külön írunk"));
  const en = decisionEmail({ locale: "en", name: "Teri", approved: slots, rejected: [], paymentUrl: null, due: null, free: true });
  assert.ok(en.text.includes("nothing to pay"));
});

/** Egyszerű PostgREST + Resend utánzat a fizetési folyamathoz. */
function fakeBackend(request: Record<string, unknown>) {
  const mails: Array<{ to: string[]; subject: string; text: string }> = [];
  const patches: Array<Record<string, unknown>> = [];
  const matches = (params: URLSearchParams) => [...params].every(([key, value]) => {
    if (key === "select" || key === "id") return true;
    if (value === "is.null") return request[key] === null || request[key] === undefined;
    if (value.startsWith("eq.")) return String(request[key]) === value.slice(3);
    return true;
  });
  const fetchMock = async (input: string | URL, options: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = options.method ?? "GET";
    if (url.hostname === "api.resend.com") {
      mails.push(JSON.parse(String(options.body)));
      return Response.json({ id: "mail" });
    }
    const table = url.pathname.split("/rest/v1/")[1];
    if (table === "settings") return Response.json([]);
    if (table === "studio_slots") return new Response(null, { status: 204 });
    if (table === "access_reminders") return Response.json([{ day: "x" }]);
    if (table === "studio_requests" && method === "GET") return Response.json([request]);
    if (table === "studio_requests" && method === "PATCH") {
      const body = JSON.parse(String(options.body));
      if (!matches(url.searchParams)) return Response.json([]);
      Object.assign(request, body);
      patches.push(body);
      return Response.json([{ id: request.id }]);
    }
    throw new Error(`unexpected ${method} ${url}`);
  };
  return { mails, patches, fetchMock };
}

function freeRequest(overrides: Record<string, unknown> = {}) {
  return {
    id: "0f1e2d3c-4b5a-4968-8776-655443322110", customer, lesson_type: "privat", created_at: "2099-01-01T00:00:00Z",
    decision_notified_at: null, payment_status: null, payment_due: null, payment_reminded_at: null, stripe_session_id: null,
    stripe_session_expires_at: null, stripe_payment_intent: null, paid_at: null, paid_via: null, paid_amount: null, billing: null,
    invoice_status: null, invoice_id: null, invoice_number: null, invoice_error: null, invoice_attempts: 0, invoice_claimed_at: null,
    access_sent_at: null, studio_paid_notified_at: null, access_reminders_enabled: false, payment_overdue_notified_at: null,
    coupon_code: "TANAR100", coupon_percent: 100,
    studio_slots: [{ id: "s1", room: "Astoria - Nagy Terem", date: "2099-01-05", hour: 10, duration_minutes: 60, price: 0, status: "approved" }],
    ...overrides,
  };
}

async function withBackend(request: Record<string, unknown>, fn: (b: ReturnType<typeof fakeBackend>) => Promise<void>) {
  const keys = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY", "RESEND_FROM_EMAIL", "STRIPE_SECRET_KEY", "GOOGLE_SERVICE_ACCOUNT_JSON"];
  const original = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;
  const backend = fakeBackend(request);
  Object.assign(process.env, { SUPABASE_URL: "https://test.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k", RESEND_API_KEY: "re_test", RESEND_FROM_EMAIL: "x@example.hu" });
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  globalThis.fetch = backend.fetchMock as typeof fetch;
  try {
    await fn(backend);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(original)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test("100%-os kupon jóváhagyás után: fizetve (kuponnal), számla nélkül, ingyenes e-mail", async () => {
  const request = freeRequest();
  assert.ok(isFreeBooking(request, request.studio_slots));
  await withBackend(request, async ({ mails }) => {
    await notifyDecisionIfComplete(request.id);
    assert.equal(request.payment_status, "paid");
    assert.equal(request.paid_via, "coupon");
    assert.equal(request.paid_amount, 0);
    assert.equal(request.invoice_status, "skipped");
    assert.equal(request.access_reminders_enabled, true); // a bejutási infók 24 órával előtte mennek
    assert.equal(mails.length, 1);
    assert.ok(mails[0].text.includes("kuponnal ingyenes"));
    assert.ok(!mails[0].text.includes("Fizetés:"));
  });
});

test("50%-os kupon: nem ingyenes, a szokásos fizetési folyamat marad", async () => {
  const request = freeRequest({ coupon_code: "TANAR50", coupon_percent: 50,
    studio_slots: [{ id: "s1", room: "Astoria - Nagy Terem", date: "2099-01-05", hour: 10, duration_minutes: 60, price: 500, status: "approved" }] });
  assert.ok(!isFreeBooking(request, request.studio_slots));
  await withBackend(request, async ({ mails }) => {
    await notifyDecisionIfComplete(request.id);
    assert.equal(request.payment_status, null); // online fizetés nincs bekapcsolva → mint eddig
    assert.equal(request.paid_via, null);
    assert.ok(mails[0].text.includes("A fizetés részleteiről külön írunk"));
  });
});

test("admin ingyenes foglalás e-mail nélkül: fizetve (kuponnal), az ügyfél nem kap levelet", async () => {
  const request = freeRequest();
  await withBackend(request, async ({ mails }) => {
    await startAdminBookingFlow(request.id, { sendPaymentLink: false, sendAccess: false });
    assert.equal(request.paid_via, "coupon");
    assert.equal(request.access_reminders_enabled, false);
    assert.equal(mails.length, 0);
  });
});

test("időzített teendők: preview deployon nem futnak (ugyanaz az adatbázis, de preview link és teszt kulcs)", async () => {
  const { paymentJobsAllowed } = await import("../lib/payment-flow.ts");
  const original = { env: process.env.VERCEL_ENV, flag: process.env.PAYMENT_JOBS_ON_PREVIEW };
  try {
    delete process.env.PAYMENT_JOBS_ON_PREVIEW;
    process.env.VERCEL_ENV = "production";
    assert.equal(paymentJobsAllowed(), true);
    process.env.VERCEL_ENV = "preview";
    assert.equal(paymentJobsAllowed(), false);
    process.env.PAYMENT_JOBS_ON_PREVIEW = "true";
    assert.equal(paymentJobsAllowed(), true);
    delete process.env.VERCEL_ENV;
    delete process.env.PAYMENT_JOBS_ON_PREVIEW;
    assert.equal(paymentJobsAllowed(), true); // helyben (nem Vercelen) fut
  } finally {
    if (original.env === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = original.env;
    if (original.flag === undefined) delete process.env.PAYMENT_JOBS_ON_PREVIEW; else process.env.PAYMENT_JOBS_ON_PREVIEW = original.flag;
  }
});
