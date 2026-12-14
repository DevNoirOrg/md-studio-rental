"use client";

import { useRef, useState } from "react";
import { withBase } from "@/lib/base-path";
import { normalizeCouponCode } from "@/lib/coupons";

export type CouponStatus = "idle" | "checking" | "invalid" | "error";

/**
 * Kuponkód beírása és ellenőrzése a foglalási űrlapokon (publikus és admin).
 * A beváltott kupon csak előnézet: foglaláskor a szerver újra ellenőrzi a kódot.
 */
export function useCoupon() {
  const [input, setInput] = useState("");
  const [applied, setApplied] = useState<{ code: string; percent: number } | null>(null);
  const [status, setStatus] = useState<CouponStatus>("idle");
  const request = useRef(0);

  async function apply(): Promise<void> {
    const code = normalizeCouponCode(input);
    if (!code) return;
    const id = ++request.current;
    setStatus("checking");
    try {
      const response = await fetch(withBase(`/api/coupons?code=${encodeURIComponent(code)}`), { cache: "no-store" });
      const result = (await response.json()) as { valid?: boolean; code?: string; percent?: number };
      if (id !== request.current) return;
      if (!response.ok) {
        setStatus("error");
        return;
      }
      if (result.valid && result.code && typeof result.percent === "number") {
        setApplied({ code: result.code, percent: result.percent });
        setInput(result.code);
        setStatus("idle");
      } else {
        setApplied(null);
        setStatus("invalid");
      }
    } catch {
      if (id === request.current) setStatus("error");
    }
  }

  function change(value: string): void {
    setInput(value);
    setStatus("idle");
    if (applied && normalizeCouponCode(value) !== applied.code) setApplied(null);
  }

  function remove(): void {
    request.current++;
    setInput("");
    setApplied(null);
    setStatus("idle");
  }

  /** A beküldendő kód: a beváltott, vagy a beírt (a szerver ellenőrzi; érvénytelennél hibát ad). */
  const submitCode = applied?.code ?? (normalizeCouponCode(input) || undefined);

  return { input, applied, status, apply, change, remove, submitCode, percent: applied?.percent ?? 0 };
}
