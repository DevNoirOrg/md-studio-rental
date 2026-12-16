import test from "node:test";
import assert from "node:assert/strict";
import { computeLessonTypes, computeRevenue, niceScale, shortAmount } from "../lib/revenue.ts";

test("bevételek: helyszínenként és a foglalás napjának hónapjában, befizetett / nincs kifizetve", () => {
  const data = computeRevenue([
    { room: "Astoria - Nagy Terem", date: "2026-12-03", price: 12000, paid: true, lessonType: "privat", hours: 1.5 },
    { room: "Astoria - Kis Terem", date: "2026-12-20", price: 8000, paid: false, lessonType: "forgatas", hours: 1 },
    { room: "Opera - Közepes Terem", date: "2026-12-05", price: 6000, paid: true, lessonType: "kiscsoportos", hours: 2 },
    { room: "Opera - Nagy Terem", date: "2027-01-02", price: 9000, paid: false, lessonType: "privat", hours: 1 }, // másik év → nem számít
    { room: "Astoria - Nagy Terem", date: "2026-01-10", price: 0, paid: true, lessonType: "privat", hours: 2 }, // 100%-os kupon
  ], 2026);
  assert.deepEqual(data.months[11].studios, { astoria: { paid: 12000, unpaid: 8000 }, opera: { paid: 6000, unpaid: 0 } });
  assert.deepEqual(data.months[0].studios.astoria, { paid: 0, unpaid: 0 });
  assert.deepEqual(data.totals, { astoria: { paid: 12000, unpaid: 8000 }, opera: { paid: 6000, unpaid: 0 } });
  assert.equal(data.months.length, 12);
});

test("bevételek: óratípus szűrő és óratípusonkénti összesítés (Ft + óra)", () => {
  const slots = [
    { room: "Astoria - Nagy Terem", date: "2026-12-03", price: 12000, paid: true, lessonType: "privat" as const, hours: 1.5 },
    { room: "Astoria - Kis Terem", date: "2026-12-20", price: 20000, paid: false, lessonType: "forgatas" as const, hours: 1 },
    { room: "Astoria - Nagy Terem", date: "2026-11-10", price: 0, paid: true, lessonType: "privat" as const, hours: 2 }, // kuponos
    { room: "Opera - Nagy Terem", date: "2026-12-05", price: 6000, paid: true, lessonType: "kiscsoportos" as const, hours: 2 },
  ];
  const onlyFilming = computeRevenue(slots, 2026, "forgatas");
  assert.deepEqual(onlyFilming.totals, { astoria: { paid: 0, unpaid: 20000 }, opera: { paid: 0, unpaid: 0 } });
  const byType = computeLessonTypes(slots, 2026);
  assert.deepEqual(byType.astoria.privat, { amount: 12000, hours: 3.5 });
  assert.deepEqual(byType.astoria.forgatas, { amount: 20000, hours: 1 });
  assert.deepEqual(byType.opera.kiscsoportos, { amount: 6000, hours: 2 });
  assert.deepEqual(byType.opera.forgatas, { amount: 0, hours: 0 });
});

test("diagram: rövid összegek és kerek skála", () => {
  assert.equal(shortAmount(850), "850");
  assert.equal(shortAmount(12_400), "12e");
  assert.equal(shortAmount(1_240_000), "1,2M");
  assert.deepEqual(niceScale(430_000), { top: 500_000, step: 100_000 });
  assert.deepEqual(niceScale(90_000), { top: 100_000, step: 20_000 });
  const { top, step } = niceScale(430_000);
  assert.ok(top >= 430_000 && top / step <= 5);
  assert.deepEqual(niceScale(0), { top: 100_000, step: 25_000 });
});
