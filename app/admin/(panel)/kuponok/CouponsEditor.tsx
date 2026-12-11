"use client";

import { useState } from "react";
import { createCoupon, deleteCoupon, updateCoupon } from "@/app/admin/panel-actions";
import { Button, Card, Field, PageHeader, StatusText, formatDateTime, inputCls, useSaver } from "@/components/admin/ui";

export interface CouponRow {
  id: string;
  code: string;
  percent: number;
  active: boolean;
  note: string;
  uses: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

type Draft = { code: string; percent: string; note: string; active: boolean };
const emptyDraft: Draft = { code: "", percent: "", note: "", active: true };
const toInput = (d: Draft) => ({ code: d.code, percent: Number(d.percent), note: d.note, active: d.active });

/** A kupon mezői (új kupon és szerkesztés). */
function CouponFields({ draft, onChange, idPrefix }: { draft: Draft; onChange: (d: Draft) => void; idPrefix: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px] lg:grid-cols-[220px_140px_minmax(0,1fr)]">
      <Field label="Kód" htmlFor={`${idPrefix}-code`} hint="Kis- és nagybetű mindegy.">
        <input id={`${idPrefix}-code`} className={`${inputCls} uppercase`} value={draft.code} maxLength={32} placeholder="TANAR50"
          autoComplete="off" spellCheck={false} onChange={(e) => onChange({ ...draft, code: e.target.value })} />
      </Field>
      <Field label="Kedvezmény (%)" htmlFor={`${idPrefix}-percent`} hint="100% = ingyenes.">
        <input id={`${idPrefix}-percent`} className={inputCls} type="number" min={1} max={100} step={1} value={draft.percent} placeholder="50"
          onChange={(e) => onChange({ ...draft, percent: e.target.value })} />
      </Field>
      <Field label="Megjegyzés (csak az adminban látszik)" htmlFor={`${idPrefix}-note`} className="sm:col-span-2 lg:col-span-1">
        <input id={`${idPrefix}-note`} className={inputCls} value={draft.note} maxLength={200} placeholder="pl. tánctanároknak, gyakorlásra"
          onChange={(e) => onChange({ ...draft, note: e.target.value })} />
      </Field>
    </div>
  );
}

function CouponItem({ coupon }: { coupon: CouponRow }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>({ code: coupon.code, percent: String(coupon.percent), note: coupon.note, active: coupon.active });
  const { pending, status, save } = useSaver();

  return (
    <li className="py-4">
      {editing ? (
        <form className="space-y-4" onSubmit={(e) => {
          e.preventDefault();
          save(() => updateCoupon(coupon.id, toInput(draft)), "Kupon mentve.", () => setEditing(false));
        }}>
          <CouponFields draft={draft} onChange={setDraft} idPrefix={`c-${coupon.id}`} />
          {coupon.uses > 0 && (
            <p className="text-xs text-slate-500">A módosítás csak az új foglalásokra vonatkozik; a korábbi foglalások ára nem változik.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="primary" disabled={pending}>Mentés</Button>
            <Button variant="ghost" disabled={pending} onClick={() => {
              setDraft({ code: coupon.code, percent: String(coupon.percent), note: coupon.note, active: coupon.active });
              setEditing(false);
            }}>Mégse</Button>
            <StatusText status={status} />
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2">
              <span className={`font-mono text-lg font-extrabold ${coupon.active ? "text-ink" : "text-slate-400 line-through"}`}>{coupon.code}</span>
              <span className="rounded-full bg-md-pale px-2.5 py-0.5 text-sm font-extrabold text-md-teal">−{coupon.percent}%{coupon.percent === 100 ? " · ingyenes" : ""}</span>
              {!coupon.active && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-500">kikapcsolva</span>}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {coupon.note && <span>{coupon.note} · </span>}
              {coupon.uses ? `${coupon.uses} foglalásnál használták` : "még nem használták"}
              {coupon.updatedAt && coupon.updatedBy && <span className="text-slate-400"> · módosította: {coupon.updatedBy}, {formatDateTime(coupon.updatedAt)}</span>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-bold">
              <input type="checkbox" className="h-4 w-4" checked={coupon.active} disabled={pending}
                onChange={(e) => save(() => updateCoupon(coupon.id, toInput({ ...draft, code: coupon.code, percent: String(coupon.percent), note: coupon.note, active: e.target.checked })),
                  e.target.checked ? "Kupon bekapcsolva." : "Kupon kikapcsolva — ezzel a kóddal nem lehet foglalni.")} />
              Aktív
            </label>
            <Button disabled={pending} onClick={() => setEditing(true)}>Szerkesztés</Button>
            {coupon.uses === 0 && (
              <Button variant="danger" disabled={pending} onClick={() => {
                if (window.confirm(`Törlöd a(z) ${coupon.code} kupont?`)) save(() => deleteCoupon(coupon.id));
              }}>Törlés</Button>
            )}
          </div>
          {status && <div className="w-full"><StatusText status={status} /></div>}
        </div>
      )}
    </li>
  );
}

export default function CouponsEditor({ coupons, loadError }: { coupons: CouponRow[]; loadError: boolean }) {
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const { pending, status, save } = useSaver();

  return (
    <div className="pb-12">
      <PageHeader
        title="Kuponok"
        description="A foglalási űrlapon beírható kedvezménykódok. Egy kód több foglalásnál is használható; a kuponos foglalást is jóvá kell hagyni. A 100%-os kuponnal a foglalás ingyenes (nincs fizetés és számla)."
      />
      {loadError && (
        <p className="mb-6 rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
          A kuponokat nem sikerült betölteni. Ha még nem futott le a supabase/2026-12-forgatas-kuponok.sql, előbb azt kell
          lefuttatni a Supabase SQL Editorban.
        </p>
      )}
      <Card title="Kuponok">
        {coupons.length ? (
          <ul className="divide-y divide-slate-100">
            {coupons.map((c) => <CouponItem key={`${c.id}-${c.updatedAt}`} coupon={c} />)}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Még nincs kupon.</p>
        )}
      </Card>
      <Card title="Új kupon" className="mt-6">
        <form className="space-y-4" onSubmit={(e) => {
          e.preventDefault();
          save(() => createCoupon(toInput(draft)), "Kupon létrehozva.", () => setDraft(emptyDraft));
        }}>
          <CouponFields draft={draft} onChange={setDraft} idPrefix="new" />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" disabled={pending || !draft.code.trim() || !draft.percent}>Létrehozás</Button>
            <StatusText status={status} />
          </div>
        </form>
      </Card>
    </div>
  );
}
