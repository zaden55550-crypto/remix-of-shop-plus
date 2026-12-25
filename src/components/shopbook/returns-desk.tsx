import { useState } from "react";
import { Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import * as e from "@/lib/erp";
import * as flow from "@/lib/inventory-flow";
import { parseQty } from "@/lib/qty-parse";
import { listLocations } from "@/lib/locations";
import { GlassPage } from "./glass-page";
import { Field, Info, Section } from "./stock-docs-ui";
import { PayPicker, emptyPay } from "./pay-picker";
import { useBusinessErp } from "./product-search";

const customer = "Customer Return",
  supplier = "Supplier Return",
  transfer = "Transfers";
const filters: Record<string, string[]> = {
  All: [customer, supplier, transfer],
  "Customer Returns": ["Pending", "Approved", "Completed", "Rejected"],
  "Supplier Returns": ["Pending", "Approved", "Dispatched", "Completed"],
  Transfers: ["Pending", "Approved", "Dispatched", "Received", "Rejected"],
  Sent: ["In Transit", "Partial"],
  Received: ["Completed", "Partial", "Discrepancy"],
};
type Props = {
  reviewRef?: string;
  s: e.ErpState;
  tr: (v: string) => string;
  money: (n: number) => string;
  tab: string;
};
type Row = {
  id: string;
  ref: string;
  kind: flow.ReturnKind | "Transfers";
  at: number;
  status: string;
  fields: Record<string, string | number>;
  events: e.FlowEvent[];
  actions: string[];
  docId?: string;
  t?: e.Transfer;
  tags?: string[];
};
const stamp = (at?: number) => (at ? new Date(at).toLocaleString() : "—");
const labels = {
  DRAFT: "Draft",
  PENDING: "Pending Approval",
  APPROVED: "Approved",
  SENT: "Dispatched",
  RECEIVED: "Received",
  COMPLETED: "Completed",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};
const qty = (v: string) =>
  v.trim() ? (/^\s*-/.test(v) ? NaN : e.roundQty(parseQty(v) ?? NaN)) : 0;
const today = () => {
  const d = new Date();
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
function records({ s, tr, money, tab }: Props) {
  const rows: Row[] = [];
  const posted = new Set<string>();
  for (const kind of [customer, supplier] as const) {
    if (tab !== "All" && tab !== kind + "s") continue;
    const buy = kind === supplier;
    const docs = buy ? s.purchases : s.sales;
    const party = (doc: e.Sale | e.Purchase | undefined) =>
      buy
        ? (s.suppliers.find((x) => x.id === (doc as e.Purchase)?.supplierId)?.name ??
          tr("Unknown supplier"))
        : (s.customers.find((x) => x.id === (doc as e.Sale)?.customerId)?.name ?? tr("Walk-in"));
    const settlement = (v: e.ReturnCase["settlement"]) =>
      v === "Exchange" || v === "Replacement"
        ? tr(v)
        : v === "credit"
          ? tr(buy ? "Supplier credit note" : "Customer credit")
          : tr("Refund") + " · " + e.methodLabel(v, s, tr);
    for (const doc of docs)
      for (const r of doc.cases ?? []) {
        if (r.postedId) posted.add(r.postedId);
        const item = doc.items.find((x) => x.productId === r.productId);
        const cost = item && "cost" in item ? item.cost : 0;
        const events = r.events,
          at = events[0]!.at;
        rows.push({
          kind,
          docId: doc.id,
          id: r.id,
          ref: r.ref,
          status: r.status,
          at,
          events,
          fields: {
            [buy ? "Purchase" : "Sale"]: doc.ref,
            [buy ? "Supplier" : "Customer"]: party(doc),
            Product: item?.name ?? r.productId,
            Quantity: r.qty,
            ...(buy
              ? { "Buying price": money(cost), "Total value": money(cost * r.qty) }
              : { Condition: tr(r.condition) }),
            Reason: r.reason,
            "Return date": stamp(at),
            Settlement:
              settlement(r.settlement) +
              " · " +
              tr(
                r.status === "Completed"
                  ? "Settled"
                  : r.status === "Rejected"
                    ? "Rejected"
                    : "Pending",
              ),
            "Processed by": events.at(-1)!.user,
          },
          actions:
            r.status === "Pending"
              ? ["Approve", "Reject"]
              : r.status === "Approved"
                ? [buy ? "Dispatch" : "Complete", "Reject"]
                : r.status === "Dispatched"
                  ? ["Confirm Supplier Receipt"]
                  : [],
        });
      }
    const byId = new Map<string, e.Sale | e.Purchase>(docs.map((d) => [d.id, d] as const));
    for (const r of buy ? s.purchaseReturns : s.returns) {
      if (posted.has(r.id)) continue;
      const doc = byId.get("purchaseId" in r ? r.purchaseId : r.saleId);
      rows.push({
        kind,
        id: r.id,
        ref: r.ref,
        status: "Completed",
        at: r.at,
        events: [{ action: "Completed", user: r.user, at: r.at }],
        actions: [],
        fields: {
          [buy ? "Purchase" : "Sale"]: "purchaseRef" in r ? r.purchaseRef : r.saleRef,
          [buy ? "Supplier" : "Customer"]: party(doc),
          Product: r.items.map((i) => i.name).join(" / "),
          Quantity: r.items.map((i) => i.qty).join(" / "),
          ...(buy
            ? {
                "Buying price": r.items.map((i) => money(i.amount / i.qty)).join(" / "),
                "Total value": money(r.amount),
              }
            : { Condition: "—" }),
          Reason: "reason" in r ? (r.reason ?? "—") : "—",
          "Return date": stamp(r.at),
          Settlement: settlement(r.refund) + " · " + tr("Settled"),
          "Processed by": r.user,
        },
      });
    }
  }
  if (tab === "Customer Returns" || tab === "Supplier Returns")
    return rows.sort((a, b) => b.at - a.at);
  const shop = e.selectedShop(s);
  for (const t of s.transfers) {
    const events = t.events ?? [
      { action: "Created", at: t.at, user: t.user },
      ...s.movements
        .filter(
          (m) => m.source === t.ref && (m.type === "TRANSFER IN" || m.type === "TRANSFER OUT"),
        )
        .reverse()
        .map((m) => ({
          action: m.type === "TRANSFER IN" ? "Receive" : "Dispatch",
          at: m.at,
          user: m.user,
        })),
    ];
    const lines = t.lines ?? [
      {
        productId: t.productId,
        name: s.products.find((p) => p.id === t.productId)?.name ?? t.productId,
        qty: t.qty,
        received: t.status === "RECEIVED" ? t.qty : 0,
        missing: 0,
        damaged: 0,
      },
    ];
    const values = (fn: (l: e.ShipmentLine) => string | number) => lines.map(fn).join(" / ");
    const receipt = events.filter((x) => x.action === "Receive").at(-1);
    const sent = events.find((x) => x.action === "Dispatch");
    const partial = t.status === "SENT" && !!receipt,
      discrepancy = lines.some((l) => l.damaged || l.missing);
    const arrived = ["RECEIVED", "COMPLETED"].includes(t.status);
    if (
      tab === "Sent" &&
      ((shop && (t.fromId ?? e.MAIN_LOCATION) !== shop) || !(arrived || t.status === "SENT"))
    )
      continue;
    if (
      tab === "Received" &&
      ((shop && (t.toId ?? e.MAIN_LOCATION) !== shop) || !(arrived || receipt))
    )
      continue;
    const delivery = partial ? "Partial" : arrived ? "Completed" : "In Transit";
    const status =
      tab === "Received" && discrepancy
        ? "Discrepancy"
        : tab === "Sent" || tab === "Received"
          ? delivery
          : labels[t.status];
    const product = { Products: values((l) => l.name) };
    const route = { From: t.from, To: t.to };
    const sentFields = {
      "Dispatch date": stamp(sent?.at),
      Sent: values((l) => l.qty),
      Received: values((l) => l.received),
      Remaining: values(flow.remaining),
    };
    const receivedFields = {
      Expected: values((l) => l.qty),
      Received: values((l) => l.received),
      Damaged: values((l) => l.damaged),
      Missing: values((l) => l.missing),
      "Received by": receipt?.user ?? "—",
      "Confirmation date": stamp(receipt?.at),
    };
    rows.push({
      id: t.id,
      ref: t.ref,
      kind: transfer,
      at: t.at,
      t,
      events,
      status,
      tags:
        tab === "Received"
          ? [...(partial ? ["Partial"] : []), ...(discrepancy ? ["Discrepancy"] : [])]
          : tab === transfer
            ? [...(arrived ? ["Received"] : []), ...(t.status === "PENDING" ? ["Pending"] : [])]
            : [],
      fields:
        tab === "Sent"
          ? { ...route, ...product, ...sentFields }
          : tab === "Received"
            ? { ...route, ...product, ...receivedFields }
            : {
                Date: t.date ?? stamp(t.at),
                ...route,
                ...product,
                Quantity: values((l) => l.qty),
                Priority: tr(t.priority ?? "Normal"),
                "Created by": t.user,
                Reason: t.reason ?? "—",
                Notes: t.note ?? "—",
              },
      actions: t.lines
        ? flow.transitions[t.status]
        : t.status === "SENT"
          ? ["Receive", "Cancel transfer"]
          : t.status === "PENDING"
            ? ["Dispatch", "Cancel transfer"]
            : [],
    });
  }
  return rows.sort((a, b) => b.at - a.at);
}

function examples(props: Props): Row[] {
  const at = Date.now() - 3600000;
  const sample = (kind: Row["kind"], ref: string, status: string, fields: Row["fields"]): Row => ({
    kind,
    id: ref,
    ref,
    status,
    fields,
    at,
    actions: [],
    events: [{ action: status, user: "Amina", at }],
  });
  return [
    sample(customer, "CRQ-012", "Pending", {
      Sale: "SAL-408",
      Customer: "James Otieno",
      Product: "Electric kettle",
      Quantity: 1,
      Condition: "Damaged",
      Reason: "Leaking base",
      "Return date": stamp(at),
      Settlement: "Refund · Pending",
      "Processed by": "Amina",
    }),
    sample(supplier, "SRQ-009", "Approved", {
      Purchase: "PUR-154",
      Supplier: "Nairobi Wholesale",
      Product: "Sunflower oil 1L",
      Quantity: 4,
      "Buying price": "240",
      "Total value": "960",
      Reason: "Broken seals",
      "Return date": stamp(at),
      Settlement: "Supplier credit note · Pending",
      "Processed by": "Amina",
    }),
    ...records({
      ...props,
      s: {
        ...e.empty(),
        transfers: [
          {
            id: "sample-tr",
            ref: "TR-028",
            at,
            user: "Amina",
            date: today(),
            from: "Industrial Area",
            to: "Westlands",
            priority: "High",
            reason: "Weekend restock",
            note: "Morning delivery",
            productId: "rice",
            qty: 24,
            status: "SENT",
            lines: [
              {
                productId: "rice",
                name: "Basmati rice 5kg",
                qty: 24,
                received: 12,
                missing: 0,
                damaged: 1,
              },
            ],
            events: [
              { action: "Submitted", at: at - 7200000, user: "Amina" },
              { action: "Approve", at: at - 6000000, user: "Otieno" },
              { action: "Dispatch", at: at - 5400000, user: "Amina" },
              { action: "Receive", at, user: "Grace", detail: "12 received, 1 damaged" },
            ],
          },
        ],
      },
    }).map((row) => ({ ...row, actions: [] })),
  ];
}
function LineInput({
  label,
  onChange,
  initial,
}: {
  initial?: string;
  label: string;
  onChange: (v: string) => void;
}) {
  return (
    <input
      aria-label={label}
      defaultValue={initial}
      placeholder="0"
      className="w-full min-w-0"
      onChange={(ev) => onChange(ev.target.value)}
    />
  );
}
type Editor = Props & { save: (work: () => unknown) => void };
function TransferForm({ tr, save, draft }: Editor & { draft?: e.Transfer }) {
  const full = useBusinessErp();
  const locations = listLocations(full).filter((l) => l.active !== false);
  const [from, setFrom] = useState(draft?.fromId ?? e.activeShop(full)),
    [to, setTo] = useState(draft?.toId ?? ""),
    [date, setDate] = useState(() => draft?.date ?? today());
  const [priority, setPriority] = useState(draft?.priority ?? "Normal"),
    [reason, setReason] = useState(draft?.reason ?? ""),
    [note, setNote] = useState(draft?.note ?? "");
  const line = () => ({ key: e.uid(), productId: "", amount: "" });
  const [items, setItems] = useState(
    () =>
      draft?.lines?.map((l) => ({
        key: e.uid(),
        productId: l.productId,
        amount: String(l.qty),
      })) ?? [line()],
  );
  const products = full.products
    .filter((p) => !p.archived)
    .map((p) => ({ ...p, stock: e.shopStock(full, p, from) }))
    .filter((p) => p.stock > 0);
  const [version] = useState(() => draft?.events?.length ?? 0);
  const submit = (asDraft: boolean) =>
    save(() =>
      flow.requestTransfer(
        {
          fromId: from,
          toId: to,
          date,
          reason,
          priority,
          note,
          items: items.map((i) => ({ productId: i.productId, qty: qty(i.amount) })),
        },
        asDraft,
        draft ? { id: draft.id, version } : undefined,
      ),
    );
  return (
    <>
      <div className="rt-grid">
        <Field label={tr("Transfer Reference")}>
          <input readOnly value={draft?.ref ?? tr("Assigned on save")} />
        </Field>
        <Field label={tr("Transfer Date")}>
          <input type="date" value={date} onChange={(ev) => setDate(ev.target.value)} />
        </Field>
        <Field label={tr("From Location")}>
          <select
            value={from}
            onChange={(ev) => {
              setFrom(ev.target.value);
              setItems([line()]);
              setTo("");
            }}
          >
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tr("To Location")}>
          <select value={to} onChange={(ev) => setTo(ev.target.value)}>
            <option value="">{tr("Choose destination")}</option>
            {locations
              .filter((l) => l.id !== from)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
          </select>
        </Field>
      </div>
      {locations.length < 2 && <p>{tr("Add a second location in Settings to transfer stock.")}</p>}
      <Section
        title={tr("Products")}
        aside={
          <button className="sd-btn" onClick={() => setItems([...items, line()])}>
            + {tr("Add product")}
          </button>
        }
      >
        <div className="rt-line">
          <span>{tr("Product")}</span>
          <span>{tr("Quantity")}</span>
          <span />
        </div>
        {items.map((i) => (
          <div className="rt-line" key={i.key}>
            <select
              aria-label={tr("Product")}
              value={i.productId}
              onChange={(ev) =>
                setItems(items.map((x) => (x === i ? { ...x, productId: ev.target.value } : x)))
              }
            >
              <option value="">
                {tr(products.length ? "Choose product" : "No available stock")}
              </option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.stock} {p.unit}
                </option>
              ))}
            </select>
            <LineInput
              initial={i.amount}
              label={tr("Quantity")}
              onChange={(amount) => setItems(items.map((x) => (x === i ? { ...x, amount } : x)))}
            />
            <button
              disabled={items.length === 1}
              aria-label={tr("Remove product")}
              onClick={() => setItems(items.filter((x) => x !== i))}
            >
              <Trash2 size={18} />
            </button>
          </div>
        ))}
      </Section>
      <div className="rt-grid">
        <Field label={tr("Transfer Reason")}>
          <input value={reason} onChange={(ev) => setReason(ev.target.value)} />
        </Field>
        <Field label={tr("Priority")}>
          <select value={priority} onChange={(ev) => setPriority(ev.target.value)}>
            {["Normal", "High", "Urgent"].map((v) => (
              <option value={v} key={v}>
                {tr(v)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label={tr("Notes")}>
        <textarea rows={2} value={note} onChange={(ev) => setNote(ev.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-2 items-center">
        <strong className="mr-auto">
          {items.filter((i) => i.productId).length} {tr("Products")} · {tr("Quantity")}{" "}
          {e.roundQty(items.reduce((n, i) => n + (qty(i.amount) || 0), 0))}
        </strong>
        <button className="sd-btn" onClick={() => submit(true)}>
          {tr("Save Draft")}
        </button>
        <button className="rt-main" onClick={() => submit(false)}>
          {tr("Submit Transfer")}
        </button>
      </div>
    </>
  );
}

function ReturnForm({ s, tr, money, save, tab }: Editor) {
  const buy = tab === "Supplier Returns";
  const docs = buy ? s.purchases.filter((p) => !p.cancelled) : s.sales;
  const [id, setId] = useState(""),
    [product, setProduct] = useState(""),
    [amount, setAmount] = useState(""),
    [reason, setReason] = useState("");
  const [condition, setCondition] = useState<e.ReturnCase["condition"]>("Resalable");
  const [mode, setMode] = useState("Refund"),
    [pay, setPay] = useState(() => emptyPay(e.defaultMethod(s)));
  const doc = docs.find((d) => d.id === id),
    item = doc?.items.find((i) => i.productId === product);
  const total =
    (qty(amount) || 0) *
    (item
      ? "price" in item
        ? item.price * (doc && "subtotal" in doc && doc.subtotal ? doc.total / doc.subtotal : 1)
        : item.cost
      : 0);
  const submit = () =>
    save(() => {
      const settlement = mode === "Refund" ? pay.mode : mode;
      if (settlement === "ppay") throw Error("Choose one refund method");
      return flow.requestReturn(buy ? supplier : customer, id, {
        productId: product,
        qty: qty(amount),
        reason,
        condition,
        settlement: settlement as e.ReturnCase["settlement"],
      });
    });
  return (
    <>
      <div className="rt-grid">
        <Field label={tr(buy ? "Original purchase" : "Original sale")}>
          <select
            value={id}
            onChange={(ev) => {
              setId(ev.target.value);
              setProduct("");
            }}
          >
            <option value="">
              {tr(docs.length ? "Choose reference" : "No original documents")}
            </option>
            {docs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.ref} · {stamp(d.at)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tr("Product")}>
          <select value={product} onChange={(ev) => setProduct(ev.target.value)}>
            <option value="">{tr("Choose product")}</option>
            {doc?.items.map((i, index) => (
              <option key={index} value={i.productId}>
                {i.name} · {flow.available(doc, i.productId)} {tr("available")}
              </option>
            ))}
          </select>
        </Field>
        <Field label={tr("Quantity Returned")}>
          <LineInput label={tr("Quantity Returned")} onChange={setAmount} />
        </Field>
        <Field label={tr("Reason for Return")}>
          <input value={reason} onChange={(ev) => setReason(ev.target.value)} />
        </Field>
        {!buy && (
          <Field label={tr("Condition")}>
            <select
              value={condition}
              onChange={(ev) => setCondition(ev.target.value as typeof condition)}
            >
              {["Resalable", "Damaged", "Quarantined"].map((v) => (
                <option value={v} key={v}>
                  {tr(v)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={tr("Settlement")}>
          <select value={mode} onChange={(ev) => setMode(ev.target.value)}>
            <option value="Refund">{tr("Refund")}</option>
            <option value="credit">{tr(buy ? "Supplier credit note" : "Customer credit")}</option>
            <option value={buy ? "Replacement" : "Exchange"}>
              {tr(buy ? "Replacement" : "Exchange")} · {tr("Same product")}
            </option>
          </select>
        </Field>
      </div>
      {mode === "Refund" && (
        <PayPicker
          value={pay}
          onChange={setPay}
          total={total}
          money={money}
          tr={tr}
          allowCredit={false}
        />
      )}
      <button className="rt-main self-end" onClick={submit}>
        {tr("Submit Return")}
      </button>
    </>
  );
}

function Detail({ row, tr, save, tab, s, money }: Editor & { row: Row }) {
  const t = row.t;
  const [editing, setEditing] = useState(false);
  const receiving = t?.lines && row.actions.includes("Receive");
  const [counts, setCounts] = useState(
    () => t?.lines?.map(() => ({ received: 0, damaged: 0, missing: 0 })) ?? [],
  );
  const [note, setNote] = useState("");
  if (editing && t?.status === "DRAFT")
    return <TransferForm s={s} money={money} tr={tr} tab={tab} save={save} draft={t} />;
  function act(action: string) {
    save(() => {
      if (row.kind !== transfer) return flow.advanceReturn(row.kind, row.docId!, row.id, action);
      if (t?.lines) return flow.advanceTransfer(row.id, action, counts, note);
      return (
        action === "Receive"
          ? e.receiveTransfer
          : action === "Dispatch"
            ? e.sendTransfer
            : e.cancelTransfer
      )(row.id);
    });
  }
  return (
    <>
      <div className="rt-grid">
        <Info k={tr("Status")} v={tr(t ? labels[t.status] : row.status)} />
        {Object.entries(row.fields).map(([k, v]) => (
          <Info key={k} k={tr(k)} v={String(v)} />
        ))}
      </div>
      {t?.lines && (
        <Section title={tr(t.status === "SENT" ? "Stock in transit" : "Products")}>
          {t.lines.map((l, i) => (
            <div key={l.productId} className="py-2">
              <strong>
                {l.name} · {l.qty}
              </strong>
              {["SENT", "RECEIVED", "COMPLETED"].includes(t.status) && (
                <p>
                  {tr("Received")} {l.received} · {tr("Damaged")} {l.damaged} · {tr("Missing")}{" "}
                  {l.missing} · {tr("Remaining")} {flow.remaining(l)}
                </p>
              )}
              {receiving && flow.remaining(l) > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {(["received", "damaged", "missing"] as const).map((key) => {
                    const label = tr(key[0]!.toUpperCase() + key.slice(1));
                    return (
                      <Field label={label} key={key}>
                        <LineInput
                          label={label + " · " + l.name}
                          onChange={(v) =>
                            setCounts(counts.map((x, j) => (j === i ? { ...x, [key]: qty(v) } : x)))
                          }
                        />
                      </Field>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
          {receiving && (
            <Field label={tr("Delivery notes")}>
              <input value={note} onChange={(ev) => setNote(ev.target.value)} />
            </Field>
          )}
        </Section>
      )}
      <Section title={tr("History")}>
        {row.events.map((x, i) => (
          <p key={i}>
            <strong>{tr(x.action)}</strong> · {x.user} · {stamp(x.at)} {x.detail}
          </p>
        ))}
      </Section>
      <div className="flex gap-2 justify-end">
        {t?.status === "DRAFT" && (
          <button className="sd-btn" onClick={() => setEditing(true)}>
            {tr("Edit Draft")}
          </button>
        )}
        {row.actions.map((action) => (
          <button
            key={action}
            className={
              action.startsWith("Cancel") || action === "Reject" ? "sd-btn is-danger" : "rt-main"
            }
            onClick={() => act(action)}
          >
            {tr(action)}
          </button>
        ))}
      </div>
    </>
  );
}
export function ReturnsDesk(props: Props) {
  const { s, tr, tab } = props;
  const rows = records(props);
  const [q, setQ] = useState(""),
    [filter, setFilter] = useState("All"),
    [open, setOpen] = useState(() => rows.find(r => r.ref === props.reviewRef)?.id ?? "");
  const demo =
    !rows.length &&
    !s.sales.length &&
    !s.purchases.length &&
    !s.transfers.length &&
    !s.products.length &&
    !e.selectedShop(s);
  const source = demo ? examples(props) : rows;
  const kind =
    tab === transfer || tab === "Received" || tab === "Sent"
      ? transfer
      : tab === "Customer Returns"
        ? customer
        : supplier;
  const shown = source.filter(
    (r) =>
      (tab === "All" || r.kind === kind) &&
      (filter === "All" ||
        (tab === "All" ? filter === r.kind : filter === r.status || r.tags?.includes(filter))) &&
      [r.ref, tr(r.kind), tr(r.status), ...Object.values(r.fields), ...r.events.map((x) => x.user)]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const selected = source.find((x) => x.id === open);
  const create =
    tab === transfer
      ? "New Transfer"
      : tab === "Customer Returns"
        ? "New Customer Return"
        : tab === "Supplier Returns"
          ? "New Supplier Return"
          : "";
  const save = (work: () => unknown) => {
    try {
      work();
      setOpen("");
      setFilter("All");
      setQ("");
      toast.success(tr("Saved"));
    } catch (err) {
      toast.error(tr((err as Error).message));
    }
  };
  const cells = (r: Row) =>
    tab === "All"
      ? {
          Type: tr(r.kind === transfer ? "Transfer" : r.kind),
          Date: stamp(r.at),
          "Customer / Supplier / Route":
            r.fields["Customer"] ??
            r.fields["Supplier"] ??
            [r.fields["From"], r.fields["To"]].join(" → "),
          Product: r.fields["Product"] ?? r.fields["Products"],
          Quantity: r.fields["Quantity"],
          "Processed by": r.events.at(-1)?.user,
        }
      : r.fields;
  return (
    <div className="rt-desk">
      <div className="pw-toolbar rt-tools">
        <label className="relative">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            aria-label={tr("Search")}
            value={q}
            onChange={(ev) => setQ(ev.target.value)}
            placeholder={tr("Search")}
          />
        </label>
        <div className="pw-list-controls pw-toolbar-filters rt-filters">
          <div className="pw-stock-filter" role="group" aria-label={tr("Filters")}>
            {["All", ...(filters[tab] ?? [])].map((f) => (
              <button
                type="button"
                key={f}
                className="pw-stock-chip"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
              >
                {tr(f)}
              </button>
            ))}
          </div>
        </div>
        {create && (
          <button className="pw-add rt-main ml-auto" onClick={() => setOpen("new")}>
            <Plus size={18} />
            {tr(create)}
          </button>
        )}
      </div>
      {demo && <p className="sd-muted">{tr("Sample records · Read only")}</p>}
      <div className="rt-list">
        {shown.length ? (
          <table>
            <thead>
              <tr>
                {["Reference", "Status", ...Object.keys(cells(shown[0]!))].map((k) => (
                  <th key={k}>{tr(k)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} onClick={() => setOpen(r.id)}>
                  <td>
                    <button>{r.ref}</button>
                  </td>
                  <td>
                    <span className="rt-status" data-state={r.status}>
                      {tr(r.status)}
                    </span>
                  </td>
                  {Object.entries(cells(r)).map(([k, v]) => (
                    <td key={k}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-center py-12">
            {tr(q || filter !== "All" ? "No matching records" : "No records yet")}
          </p>
        )}
      </div>
      {(selected || open === "new") && (
        <GlassPage
          narrow
          label={selected ? tr(selected.kind) + " · " + selected.ref : tr(create)}
          onClose={() => setOpen("")}
        >
          <div className="rt-edit">
            {selected ? (
              <Detail {...props} row={selected} save={save} />
            ) : tab === transfer ? (
              <TransferForm {...props} save={save} />
            ) : (
              <ReturnForm {...props} save={save} />
            )}
          </div>
        </GlassPage>
      )}
    </div>
  );
}
