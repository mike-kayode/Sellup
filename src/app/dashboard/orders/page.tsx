"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ShoppingCart,
  MessageCircle,
  Clock,
  Loader2,
  CheckCircle2,
  XCircle,
  Search,
} from "lucide-react";
import { getSupabaseClient } from "@/lib/supabase/client";
import { ORDER_STATUS_COLORS, ORDER_STATUS_LABELS } from "@/lib/constants";

interface Order {
  id: string;
  orderNumber: string;
  items: Array<{ name: string; quantity: number; total: string }>;
  total: string;
  status: string;
  paymentStatus: string | null;
  customerId: string;
  createdAt: string;
}

interface Store {
  id: string;
  storeName: string;
  whatsappNumber: string;
}

/**
 * Sales are tracked in four buckets so the merchant can see at a glance what
 * is still open and what has been closed:
 *   Pending      -> new order, not yet accepted
 *   In progress  -> confirmed / preparing / ready for delivery
 *   Closed       -> completed (the sale is done)
 *   Cancelled    -> cancelled (stock has been returned)
 */
type Bucket = "all" | "pending" | "progress" | "closed" | "cancelled";

const BUCKETS: Array<{
  id: Exclude<Bucket, "all">;
  label: string;
  statuses: string[];
  icon: typeof Clock;
  tone: string;
}> = [
  { id: "pending", label: "Pending", statuses: ["pending"], icon: Clock, tone: "text-amber-600 bg-amber-50" },
  {
    id: "progress",
    label: "In progress",
    statuses: ["confirmed", "preparing", "ready"],
    icon: Loader2,
    tone: "text-blue-600 bg-blue-50",
  },
  { id: "closed", label: "Closed (completed)", statuses: ["completed"], icon: CheckCircle2, tone: "text-green-600 bg-green-50" },
  { id: "cancelled", label: "Cancelled", statuses: ["cancelled"], icon: XCircle, tone: "text-red-600 bg-red-50" },
];

const STATUS_OPTIONS = ["pending", "confirmed", "preparing", "ready", "completed", "cancelled"] as const;

type Range = "7" | "30" | "90" | "all";

function bucketOf(status: string): Exclude<Bucket, "all"> {
  return BUCKETS.find((b) => b.statuses.includes(status))?.id ?? "pending";
}

function naira(n: number): string {
  return `₦${n.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState("");
  const [loading, setLoading] = useState(true);
  const [bucket, setBucket] = useState<Bucket>("all");
  const [range, setRange] = useState<Range>("30");
  const [query, setQuery] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  async function getToken(): Promise<string | null> {
    const supabase = getSupabaseClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token || null;
  }

  async function loadStores() {
    try {
      const token = await getToken();
      if (!token) {
        router.push("/login");
        return;
      }
      const res = await fetch("/api/stores/list", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        const data = await res.json();
        setStores(data.stores || []);
        if (data.stores && data.stores.length > 0) setSelectedStoreId(data.stores[0].id);
      }
    } catch (err) {
      console.error("Error loading stores:", err);
    } finally {
      setLoading(false);
    }
  }

  async function loadOrders() {
    try {
      const token = await getToken();
      if (!token) return;
      const res = await fetch("/api/orders/list", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ storeId: selectedStoreId }),
      });
      if (res.ok) {
        const data = await res.json();
        setOrders(data.orders || []);
      }
    } catch (err) {
      console.error("Error loading orders:", err);
    }
  }

  async function changeStatus(order: Order, status: string) {
    if (status === order.status) return;
    if (status === "cancelled" && !window.confirm(`Cancel order #${order.orderNumber}? Its items go back into stock and it can't be reopened.`)) {
      return;
    }
    setSavingId(order.id);
    setNotice(null);
    try {
      const token = await getToken();
      const res = await fetch("/api/orders/update-status", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderId: order.id, status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ type: "error", text: data.error || "Couldn't update the order. Please try again." });
        return;
      }
      setOrders((list) => list.map((o) => (o.id === order.id ? { ...o, status } : o)));
      setNotice({
        type: "ok",
        text: `Order #${order.orderNumber} is now ${ORDER_STATUS_LABELS[status as keyof typeof ORDER_STATUS_LABELS] || status}.`,
      });
    } catch {
      setNotice({ type: "error", text: "Network error. Please try again." });
    } finally {
      setSavingId(null);
    }
  }

  useEffect(() => {
    loadStores();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedStoreId) loadOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStoreId]);

  const inRange = useMemo(() => {
    if (range === "all") return orders;
    // Snapshot "now" once per recompute.
    const cutoff = new Date().getTime() - Number(range) * 86_400_000;
    return orders.filter((o) => new Date(o.createdAt).getTime() >= cutoff);
  }, [orders, range]);

  const summary = useMemo(() => {
    const base = Object.fromEntries(BUCKETS.map((b) => [b.id, { count: 0, value: 0 }])) as Record<
      Exclude<Bucket, "all">,
      { count: number; value: number }
    >;
    for (const o of inRange) {
      const s = base[bucketOf(o.status)];
      s.count += 1;
      s.value += Number(o.total) || 0;
    }
    const open = base.pending.count + base.progress.count;
    const decided = base.closed.count + base.cancelled.count;
    const closeRate = decided > 0 ? Math.round((base.closed.count / decided) * 100) : null;
    return { ...base, open, closeRate };
  }, [inRange]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inRange
      .filter((o) => bucket === "all" || bucketOf(o.status) === bucket)
      .filter(
        (o) =>
          !q ||
          o.orderNumber.toLowerCase().includes(q) ||
          (Array.isArray(o.items) && o.items.some((i) => i.name?.toLowerCase().includes(q)))
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [inRange, bucket, query]);

  const selectedStore = stores.find((s) => s.id === selectedStoreId);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-48 bg-gray-200 animate-pulse rounded" />
        <div className="h-40 bg-gray-100 animate-pulse rounded-2xl" />
      </div>
    );
  }

  if (stores.length === 0) {
    return (
      <div>
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">Orders</h1>
          <p className="text-gray-600">Track and manage all your customer orders</p>
        </div>
        <div className="card p-12 text-center">
          <div className="w-16 h-16 bg-gray-100 rounded-xl flex items-center justify-center mx-auto mb-4">
            <ShoppingCart className="text-gray-400" size={32} />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">No Stores Yet</h2>
          <p className="text-gray-600 mb-8 max-w-md mx-auto">Create a store to start receiving orders.</p>
          <button onClick={() => router.push("/dashboard/stores")} className="btn-primary">
            Create Store
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 mb-2">Orders &amp; sales</h1>
          <p className="text-gray-600">See what&apos;s pending, in progress, closed or cancelled</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {stores.length > 1 && (
            <select
              value={selectedStoreId}
              onChange={(e) => setSelectedStoreId(e.target.value)}
              className="input max-w-xs"
              aria-label="Store"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.storeName}
                </option>
              ))}
            </select>
          )}
          <select
            value={range}
            onChange={(e) => setRange(e.target.value as Range)}
            className="input w-auto"
            aria-label="Date range"
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="all">All time</option>
          </select>
          {selectedStore?.whatsappNumber && (
            <a
              href={`https://wa.me/${selectedStore.whatsappNumber}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-outline flex items-center gap-2"
            >
              <MessageCircle size={18} /> WhatsApp
            </a>
          )}
        </div>
      </div>

      {/* Sales by status */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        {BUCKETS.map((b) => {
          const Icon = b.icon;
          const s = summary[b.id];
          const active = bucket === b.id;
          return (
            <button
              key={b.id}
              type="button"
              onClick={() => setBucket(active ? "all" : b.id)}
              aria-pressed={active}
              className={`card p-4 text-left transition hover:shadow-md ${active ? "ring-2 ring-[#25D366]" : ""}`}
            >
              <div className="flex items-center gap-2 mb-2">
                <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${b.tone}`}>
                  <Icon size={16} />
                </span>
                <span className="text-sm font-medium text-gray-600">{b.label}</span>
              </div>
              <p className="text-2xl font-bold text-gray-900">{s.count}</p>
              <p className="text-sm text-gray-500">{naira(s.value)}</p>
            </button>
          );
        })}
      </div>
      <p className="text-sm text-gray-600 mb-6">
        <strong>{summary.open}</strong> open {summary.open === 1 ? "order" : "orders"} need attention
        {summary.closeRate !== null && (
          <>
            {" · "}
            <strong>{summary.closeRate}%</strong> of finished orders were closed as sales
          </>
        )}
        . Closed sales value: <strong>{naira(summary.closed.value)}</strong>.
      </p>

      {notice && (
        <div
          role="status"
          className={`mb-4 rounded-xl px-4 py-3 text-sm ${
            notice.type === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="flex gap-1 overflow-x-auto">
          {(["all", ...BUCKETS.map((b) => b.id)] as Bucket[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setBucket(id)}
              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium ${
                bucket === id ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              {id === "all" ? "All" : BUCKETS.find((b) => b.id === id)!.label.replace(" (completed)", "")}
            </button>
          ))}
        </div>
        <label className="relative sm:ml-auto sm:w-64">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Order number or product"
            className="input pl-9 w-full"
            aria-label="Search orders"
          />
        </label>
      </div>

      {visible.length === 0 ? (
        <div className="card p-12 text-center">
          <div className="w-16 h-16 bg-gray-100 rounded-xl flex items-center justify-center mx-auto mb-4">
            <ShoppingCart className="text-gray-400" size={32} />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">
            {orders.length === 0 ? "No Orders Yet" : "No orders match"}
          </h2>
          <p className="text-gray-600 max-w-md mx-auto">
            {orders.length === 0
              ? "Orders from customers will appear here. Share your store link to start receiving orders on WhatsApp."
              : "Try another status, a wider date range or a different search."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((order) => (
            <div key={order.id} className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <h3 className="font-bold text-gray-900">#{order.orderNumber}</h3>
                    <span
                      className={`px-2 py-1 rounded-full text-xs font-medium ${
                        ORDER_STATUS_COLORS[order.status as keyof typeof ORDER_STATUS_COLORS] ||
                        "bg-gray-100 text-gray-800"
                      }`}
                    >
                      {ORDER_STATUS_LABELS[order.status as keyof typeof ORDER_STATUS_LABELS] || order.status}
                    </span>
                    {order.paymentStatus && (
                      <span
                        className={`px-2 py-1 rounded-full text-xs font-medium ${
                          order.paymentStatus === "paid"
                            ? "bg-emerald-50 text-emerald-700"
                            : order.paymentStatus === "failed"
                              ? "bg-red-50 text-red-700"
                              : "bg-gray-100 text-gray-700"
                        }`}
                      >
                        {order.paymentStatus === "paid" ? "Paid" : `Payment: ${order.paymentStatus}`}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-gray-600 mb-1">{new Date(order.createdAt).toLocaleString("en-NG")}</p>
                  <p className="text-sm text-gray-600">
                    {Array.isArray(order.items)
                      ? order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")
                      : "Items"}
                  </p>
                </div>
                <div className="text-right space-y-2">
                  <p className="text-2xl font-bold text-[#25D366]">{naira(parseFloat(order.total) || 0)}</p>
                  <select
                    value={order.status}
                    disabled={savingId === order.id || order.status === "cancelled"}
                    onChange={(e) => changeStatus(order, e.target.value)}
                    className="input py-1.5 text-sm w-auto"
                    aria-label={`Status for order ${order.orderNumber}`}
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s === "completed" ? "Completed (closed)" : ORDER_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
