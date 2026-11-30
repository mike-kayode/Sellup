"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { getSupabaseClient } from "@/lib/supabase/client";

interface StoreHit {
  id: string;
  storeName: string;
  storeSlug: string;
  plan: string | null;
}

interface PlanOption {
  slug: string;
  name: string;
}

async function authHeader(): Promise<Record<string, string>> {
  const { data: { session } } = await getSupabaseClient().auth.getSession();
  if (!session?.access_token) throw new Error("Not authenticated");
  return { Authorization: `Bearer ${session.access_token}` };
}

/** Activate any plan for any store, effective immediately. */
export function ActivatePlanPanel({ plans, onDone }: { plans: PlanOption[]; onDone: () => void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<StoreHit[]>([]);
  const [store, setStore] = useState<StoreHit | null>(null);
  const [plan, setPlan] = useState("");
  const [months, setMonths] = useState(1);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const paidPlans = plans.filter((p) => p.slug !== "freemium");

  useEffect(() => {
    if (!plan && paidPlans[0]) setPlan(paidPlans[0].slug);
  }, [plan, paidPlans]);

  useEffect(() => {
    if (store || query.trim().length < 2) {
      setHits([]);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/subscriptions/activate?search=${encodeURIComponent(query.trim())}`, {
          headers: await authHeader(),
        });
        const data = await res.json();
        if (!cancelled && res.ok) setHits(data.stores || []);
      } catch {
        /* ignore search errors */
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, store]);

  async function activate() {
    if (!store || !plan || reason.trim().length < 3) return;
    const planName = plans.find((p) => p.slug === plan)?.name || plan;
    if (!window.confirm(`Activate ${planName} for ${store.storeName}${months ? ` for ${months} month(s)` : " with no end date"}? It takes effect immediately.`)) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/subscriptions/activate", {
        method: "POST",
        headers: { ...(await authHeader()), "Content-Type": "application/json" },
        body: JSON.stringify({ storeId: store.id, plan, months, reason: reason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Activation failed");
      setMessage({ ok: true, text: data.message || "Plan activated." });
      setStore(null);
      setQuery("");
      setReason("");
      onDone();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "Activation failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
        <Sparkles className="h-5 w-5 text-emerald-600" aria-hidden /> Activate a plan for a merchant
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        Takes effect immediately. The merchant gets every feature of the plan, including stores on the free plan with no subscription yet.
      </p>

      <div className="mt-4 grid gap-4 md:grid-cols-[2fr_1fr_1fr]">
        <div className="relative">
          <label className="text-sm font-medium text-slate-700" htmlFor="activate-store">Store</label>
          {store ? (
            <div className="mt-1 flex items-center justify-between rounded-lg border bg-white px-3 py-2">
              <span>
                <span className="font-medium">{store.storeName}</span>
                <span className="ml-2 text-sm text-slate-500">/{store.storeSlug} · now on {store.plan || "freemium"}</span>
              </span>
              <button type="button" className="text-sm underline" onClick={() => setStore(null)}>Change</button>
            </div>
          ) : (
            <>
              <input
                id="activate-store"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by store name or slug"
                className="mt-1 w-full rounded-lg border bg-white px-3 py-2"
                autoComplete="off"
              />
              {hits.length > 0 && (
                <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border bg-white shadow-lg">
                  {hits.map((h) => (
                    <li key={h.id}>
                      <button type="button" onClick={() => setStore(h)} className="flex w-full justify-between px-3 py-2 text-left hover:bg-slate-50">
                        <span>{h.storeName} <span className="text-sm text-slate-500">/{h.storeSlug}</span></span>
                        <span className="text-xs uppercase text-slate-500">{h.plan || "freemium"}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
        <div>
          <label className="text-sm font-medium text-slate-700" htmlFor="activate-plan">Plan</label>
          <select id="activate-plan" value={plan} onChange={(e) => setPlan(e.target.value)} className="mt-1 w-full rounded-lg border bg-white px-3 py-2">
            {paidPlans.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label className="text-sm font-medium text-slate-700" htmlFor="activate-months">Duration</label>
          <select id="activate-months" value={months} onChange={(e) => setMonths(Number(e.target.value))} className="mt-1 w-full rounded-lg border bg-white px-3 py-2">
            {[1, 3, 6, 12, 24].map((m) => <option key={m} value={m}>{m === 12 ? "1 year" : m === 24 ? "2 years" : `${m} month${m > 1 ? "s" : ""}`}</option>)}
            <option value={0}>No end date</option>
          </select>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-end">
        <div className="flex-1">
          <label className="text-sm font-medium text-slate-700" htmlFor="activate-reason">Reason (saved in the audit log)</label>
          <input
            id="activate-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Paid by bank transfer, ref 12345"
            className="mt-1 w-full rounded-lg border bg-white px-3 py-2"
          />
        </div>
        <button
          type="button"
          onClick={() => void activate()}
          disabled={busy || !store || !plan || reason.trim().length < 3}
          className="rounded-lg bg-emerald-600 px-5 py-2.5 font-semibold text-white disabled:opacity-50"
        >
          {busy ? "Activating…" : "Activate plan"}
        </button>
      </div>

      {message && (
        <p role={message.ok ? "status" : "alert"} className={`mt-3 text-sm font-medium ${message.ok ? "text-emerald-700" : "text-red-600"}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}
