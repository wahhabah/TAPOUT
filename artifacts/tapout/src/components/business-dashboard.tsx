import { useState, type FormEvent, type ReactNode } from "react";
import { useUser } from "@/lib/supabase-auth";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  AlertCircle, ArrowRight, Box, Check, CheckCircle2, ChevronDown,
  Clock3, ClipboardList, LoaderCircle, MapPin, PackagePlus, Pencil, Plus, RefreshCw,
  ShieldCheck, Store as StoreIcon, Trash2, UserRound, Users,
} from "lucide-react";
import {
  getGetBusinessDashboardQueryKey, getListBusinessMembershipsQueryKey,
  getListBusinessOrdersQueryKey, getListBusinessProductsQueryKey, getListStoresQueryKey,
  useAssignBusinessMembership, useCreateBusinessProduct, useGetBusinessDashboard,
  useListBusinessMemberships, useListBusinessOrders, useListBusinessProducts, useListStores,
  useRemoveBusinessMembership, useUpdateBusinessOrder, useUpdateBusinessOrderItem,
  useUpdateBusinessProduct,
} from "@workspace/api-client-react";
import type { BusinessOrder, BusinessMembership, Product, ProductInput, Store } from "@workspace/api-client-react";
import { useLanguage } from "@/lib/i18n";
import { hasSavedVariantDetails } from "@/lib/catalog-display";

type Notice = { tone: "success" | "error"; text: string };

function Surface({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[24px] border border-border bg-card shadow-[0_12px_38px_rgba(31,57,91,.045)] ${className}`}>{children}</section>;
}

function PageHeading({ kicker, title, description }: { kicker: string; title: string; description: string }) {
  const { t } = useLanguage();
  return <div className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
    <div><div className="mb-3 flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.19em] text-primary"><span className="h-px w-6 bg-cyan-500"/>{t(kicker)}</div><h1 className="text-3xl font-extrabold tracking-[-.055em] md:text-[42px]">{t(title)}</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{t(description)}</p></div>
    <div className="inline-flex items-center gap-2 self-start rounded-full border border-border bg-background px-3.5 py-2 text-[11px] font-bold text-muted-foreground md:self-auto"><span className="size-2 rounded-full bg-emerald-500"/>{t("Operations workspace")}</div>
  </div>;
}

function Feedback({ notice }: { notice: Notice | null }) {
  const { t } = useLanguage();
  if (!notice) return null;
  const success = notice.tone === "success";
  return <div role="status" className={`mb-5 flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold ${success ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200" : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"}`}><span className="shrink-0">{success ? <CheckCircle2 size={17}/> : <AlertCircle size={17}/>}</span>{t(notice.text)}</div>;
}

function QueryProblem({ retry }: { retry: () => void }) {
  const { t } = useLanguage();
  return <Surface className="px-6 py-12 text-center"><div className="mx-auto grid size-12 place-items-center rounded-2xl bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"><AlertCircle size={21}/></div><h2 className="mt-4 text-lg font-extrabold">{t("We couldn’t load this workspace")}</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">{t("Access could not be confirmed, or the service is temporarily unavailable. Please retry; this does not determine your membership.")}</p><button onClick={retry} className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-white" data-testid="button-business-retry"><RefreshCw size={15}/>{t("Retry")}</button></Surface>;
}

function Skeleton({ rows = 3 }: { rows?: number }) {
  return <div className="space-y-3" aria-label="Loading"><div className="h-24 animate-pulse rounded-2xl bg-muted"/>{Array.from({ length: rows }, (_, i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted"/>)}</div>;
}

function SignInRequired() {
  const { t } = useLanguage();
  return <div className="w-full"><div className="mx-auto max-w-2xl rounded-[30px] border border-border bg-card p-7 text-center shadow-[0_24px_70px_rgba(31,57,91,.08)] sm:p-12"><div className="mx-auto grid size-14 place-items-center rounded-[18px] bg-primary/10 text-primary"><ShieldCheck size={25}/></div><p className="mt-6 text-[10px] font-extrabold uppercase tracking-[.2em] text-primary">{t("TAPOUT / BUSINESS")}</p><h1 className="mt-3 text-3xl font-extrabold tracking-tight">{t("Sign in to your business workspace")}</h1><p className="mx-auto mt-3 max-w-md text-sm leading-6 text-muted-foreground">{t("Your business access is assigned by a platform administrator. Sign in with the Supabase account that was granted store membership.")}</p><Link href="/sign-in" className="mt-7 inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-bold text-white" data-testid="link-business-sign-in">{t("Sign in")}<ArrowRight size={16}/></Link><div className="mt-6 text-xs text-muted-foreground">{t("No self-service role claim is available.")}</div></div></div>;
}

function useSignedIn() {
  const { isLoaded, isSignedIn } = useUser();
  return { ready: isLoaded, signedIn: Boolean(isLoaded && isSignedIn) };
}

export function BusinessDashboardPage() {
  const { t } = useLanguage();
  const auth = useSignedIn();
  const dashboard = useGetBusinessDashboard({ query: { enabled: auth.signedIn, queryKey: getGetBusinessDashboardQueryKey() } });
  if (!auth.ready) return <div className="w-full"><Skeleton rows={2}/></div>;
  if (!auth.signedIn) return <SignInRequired/>;
  if (dashboard.isLoading) return <div className="w-full"><Skeleton rows={4}/></div>;
  if (dashboard.isError) return <div className="w-full"><QueryProblem retry={() => void dashboard.refetch()}/></div>;
  const stores = dashboard.data?.stores ?? [];
  return <div className="w-full">
    <PageHeading kicker="Store operations" title="Your stores, in motion." description="Manage product availability, prepare incoming orders, and verify each item at the store. Stripe test payments are handled at customer checkout; this dashboard does not process live payments."/>
    {dashboard.data?.isPlatformAdmin && <div className="mb-6 flex items-center justify-between gap-4 rounded-2xl border border-primary/20 bg-primary/[.055] p-4"><div className="flex items-center gap-3"><ShieldCheck className="shrink-0 text-primary" size={19}/><div><div className="text-sm font-extrabold">{t("Platform administrator access")}</div><div className="mt-1 text-xs text-muted-foreground">{t("Membership assignments are managed centrally.")}</div></div></div><Link href="/business/admin" className="inline-flex shrink-0 items-center gap-2 rounded-full border border-primary/20 bg-card px-4 py-2.5 text-xs font-bold text-primary" data-testid="link-business-admin">{t("Manage access")}<ArrowRight size={14}/></Link></div>}
    {!stores.length ? <Surface className="px-6 py-16 text-center"><div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary"><StoreIcon size={23}/></div><h2 className="mt-5 text-xl font-extrabold">{t("No store access assigned")}</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">{t("A platform administrator must assign your Supabase account as an owner or staff member before you can manage a store.")}</p></Surface> :
      <div className="space-y-5">{stores.map(({ store, role }) => <BusinessStorePanel key={store.id} store={store} role={role}/>)}</div>}
  </div>;
}

function BusinessStorePanel({ store, role }: { store: Store; role: "owner" | "staff" }) {
  const { t, formatMoney } = useLanguage();
  const canManageCatalog = role === "owner";
  const products = useListBusinessProducts(store.id, { query: { enabled: true, queryKey: getListBusinessProductsQueryKey(store.id) } });
  const orders = useListBusinessOrders(store.id, { query: { enabled: true, queryKey: getListBusinessOrdersQueryKey(store.id) } });
  const client = useQueryClient();
  const createProduct = useCreateBusinessProduct();
  const updateProduct = useUpdateBusinessProduct();
  const updateOrder = useUpdateBusinessOrder();
  const updateItem = useUpdateBusinessOrderItem();
  const [editing, setEditing] = useState<Product | null | false>(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const catalogMutation = createProduct.isPending || updateProduct.isPending;
  const refreshCatalog = () => client.invalidateQueries({ queryKey: getListBusinessProductsQueryKey(store.id) });
  const refreshOrders = () => client.invalidateQueries({ queryKey: getListBusinessOrdersQueryKey(store.id) });
  const saveProduct = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const genderVal = String(data.get("gender") || "men");
    const input: ProductInput = {
      name: String(data.get("name")).trim(), category: String(data.get("category")).trim(),
      gender: (genderVal === "women" || genderVal === "unisex" ? genderVal : "men"),
      description: String(data.get("description")).trim(), imageUrl: String(data.get("imageUrl")).trim(),
      price: Number(data.get("price")), unit: String(data.get("unit")).trim(),
      featured: data.get("featured") === "on", inStock: data.get("inStock") === "on",
      sizes: String(data.get("sizes") ?? "").split(",").map(size => size.trim()).filter((size, index, all) => Boolean(size) && all.indexOf(size) === index),
    };
    setBusy(true);
    const done = () => { setBusy(false); setEditing(false); setNotice({ tone: "success", text: editing ? "Product updated." : "Product added to catalog." }); void refreshCatalog(); };
    const fail = () => { setBusy(false); setNotice({ tone: "error", text: "The product could not be saved. Check the fields and retry." }); };
    if (editing) updateProduct.mutate({ storeId: store.id, productId: editing.id, data: input }, { onSuccess: done, onError: fail });
    else createProduct.mutate({ storeId: store.id, data: input }, { onSuccess: done, onError: fail });
  };
  const moveOrder = (order: BusinessOrder, status: "preparing" | "ready" | "completed") => {
    setNotice(null);
    updateOrder.mutate({ orderId: order.id, data: { status } }, {
      onSuccess: () => { setNotice({ tone: "success", text: "Order status updated." }); void refreshOrders(); },
      onError: () => setNotice({ tone: "error", text: "Order status could not be updated. Retry in a moment." }),
    });
  };
  const verifyItem = (orderId: string, itemId: string, verified: boolean) => {
    setNotice(null);
    updateItem.mutate({ orderId, itemId, data: { verified } }, {
      onSuccess: () => { setNotice({ tone: "success", text: "Item verification updated." }); void refreshOrders(); },
      onError: () => setNotice({ tone: "error", text: "Item verification could not be updated." }),
    });
  };
  return <Surface className="overflow-hidden">
    <div className="flex flex-col gap-4 border-b border-border bg-[linear-gradient(115deg,hsl(var(--secondary)/.42),transparent_62%)] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex min-w-0 items-center gap-4"><div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-card text-primary shadow-sm"><StoreIcon size={21}/></div><div className="min-w-0"><h2 className="truncate text-xl font-extrabold tracking-tight">{t(store.name)}</h2><div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"><span>{t(store.category)}</span><span className="flex items-center gap-1"><MapPin size={12}/>{t(store.location)}</span></div></div></div>
      <span className={`w-fit rounded-full px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[.12em] ${canManageCatalog ? "bg-primary/10 text-primary" : "bg-secondary text-secondary-foreground"}`}>{t(role)}</span>
    </div>
    <div className="p-5 sm:p-6"><Feedback notice={notice}/>
      <div className="grid gap-7 xl:grid-cols-[.82fr_1.18fr]">
        <section>
          <div className="mb-4 flex items-center justify-between gap-3"><div><h3 className="flex items-center gap-2 text-base font-extrabold"><Box size={17} className="text-primary"/>{t("Catalog")}</h3><p className="mt-1 text-xs text-muted-foreground">{t("Control the products shoppers can discover.")}</p></div>{canManageCatalog && <button onClick={() => setEditing(null)} className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-2.5 text-xs font-bold text-white" data-testid={`button-add-product-${store.id}`}><Plus size={14}/>{t("Add product")}</button>}</div>
          {products.isLoading ? <Skeleton rows={2}/> : products.isError ? <InlineError retry={() => void products.refetch()}/> : !products.data?.length ? <MiniEmpty icon={<PackagePlus size={19}/>} title="No products in this catalog yet." body={canManageCatalog ? "Add the first product to make the catalog ready for shoppers." : "The store owner can add products to this catalog."}/> :
             <div className="space-y-2.5">{products.data.map(product => <div key={product.id} className="flex items-center gap-3 rounded-2xl border border-border p-3" data-testid={`row-business-product-${product.id}`}><div className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted">{product.imageUrl ? <img src={product.imageUrl} alt="" loading="lazy" decoding="async" className="h-full w-full rounded-[inherit] object-contain object-center p-1" onError={e => { e.currentTarget.style.display = "none"; }}/> : <Box size={16} className="text-muted-foreground"/>}</div><div className="min-w-0 flex-1"><div className="truncate text-sm font-bold">{t(product.name)}</div><div className="mt-1 text-[11px] text-muted-foreground">{t(product.category)} · {t(product.unit)} · {t(product.inStock === false ? "Out of stock" : "In stock")}</div><div className="mt-1 truncate text-[10px] text-muted-foreground">{t("Sizes")}: {product.sizes.map(size=>t(size)).join(", ")}</div><div className="mt-1 truncate text-[10px] text-muted-foreground">{t("Colors")}: {product.colorOptions.map(option=>t(option.name)).join(", ")}</div></div><strong className="text-sm tabular-nums">{formatMoney(product.price)}</strong>{canManageCatalog && <button onClick={() => setEditing(product)} className="grid size-9 shrink-0 place-items-center rounded-xl border border-border text-muted-foreground hover:border-primary/40 hover:text-primary" aria-label={t("Edit product")} data-testid={`button-edit-product-${product.id}`}><Pencil size={15}/></button>}</div>)}</div>}
          {editing !== false && <ProductEditor key={editing ? editing.id : "new"} initial={editing || undefined} pending={catalogMutation || busy} onClose={() => setEditing(false)} onSubmit={saveProduct}/>}
        </section>
        <section>
          <div className="mb-4 flex items-center justify-between gap-3"><div><h3 className="flex items-center gap-2 text-base font-extrabold"><ClipboardList size={17} className="text-primary"/>{t("Incoming orders")}</h3><p className="mt-1 text-xs text-muted-foreground">{t("Verify each item before marking an order ready.")}</p></div><span className="rounded-full bg-muted px-3 py-1.5 text-[10px] font-bold text-muted-foreground">{t("{count} orders", { count: orders.data?.length ?? 0 })}</span></div>
          {orders.isLoading ? <Skeleton rows={2}/> : orders.isError ? <InlineError retry={() => void orders.refetch()}/> : !orders.data?.length ? <MiniEmpty icon={<ClipboardList size={19}/>} title="No incoming orders." body="New customer orders will appear here as they are submitted."/> :
            <div className="space-y-3">{orders.data.map(order => <OrderCard key={order.id} order={order} pending={updateOrder.isPending || updateItem.isPending} onVerify={verifyItem} onMove={moveOrder}/>)}</div>}
        </section>
      </div>
    </div>
  </Surface>;
}

function InlineError({ retry }: { retry: () => void }) {
  const { t } = useLanguage();
  return <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200"><p className="font-semibold">{t("This section could not load.")}</p><button onClick={retry} className="mt-2 inline-flex items-center gap-1 text-xs font-bold underline" data-testid="button-section-retry">{t("Retry")}<RefreshCw size={12}/></button></div>;
}

function MiniEmpty({ icon, title, body }: { icon: ReactNode; title: string; body: string }) {
  const { t } = useLanguage();
  return <div className="rounded-2xl border border-dashed border-border bg-background/60 px-4 py-8 text-center"><div className="mx-auto grid size-10 place-items-center rounded-xl bg-secondary text-primary">{icon}</div><h4 className="mt-3 text-sm font-bold">{t(title)}</h4><p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-muted-foreground">{t(body)}</p></div>;
}

function ProductEditor({ initial, pending, onClose, onSubmit }: { initial?: Product; pending: boolean; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  const { t } = useLanguage();
  return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/45 p-4 backdrop-blur-[2px]"><div role="dialog" aria-modal="true" aria-labelledby="product-editor-title" className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-[26px] border border-border bg-background p-5 shadow-2xl sm:p-7">
    <div className="mb-5 flex items-start justify-between"><div><p className="text-[10px] font-extrabold uppercase tracking-[.18em] text-primary">{t("Store catalog")}</p><h3 id="product-editor-title" className="mt-2 text-xl font-extrabold">{t(initial ? "Edit product" : "Add a catalog product")}</h3></div><button onClick={onClose} type="button" className="rounded-full px-3 py-1 text-sm font-bold text-muted-foreground hover:bg-muted" data-testid="button-close-product-editor">{t("Close")}</button></div>
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <Field label="Product name" name="name" required defaultValue={initial?.name}/><Field label="Category" name="category" required defaultValue={initial?.category}/>
       <div className="sm:col-span-2"><Field label="Available sizes (comma separated)" name="sizes" required defaultValue={initial?.sizes.join(", ") ?? "XS, S, M, L, XL"}/></div>
      <label className="block"><span className="mb-1.5 block text-xs font-bold">{t("Section")}</span><select name="gender" defaultValue={initial?.gender ?? "men"} className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm outline-none focus:border-primary" data-testid="select-product-gender"><option value="men">{t("Men")}</option><option value="women">{t("Women")}</option><option value="unisex">{t("Unisex")}</option></select></label>
      <Field label="Price" name="price" type="number" required min="0" step="0.01" defaultValue={initial?.price ?? ""}/>
      <div className="sm:col-span-2"><Field label="Unit" name="unit" required defaultValue={initial?.unit}/></div>
      <div className="sm:col-span-2"><Field label="Image URL" name="imageUrl" type="url" required defaultValue={initial?.imageUrl}/></div>
      <div className="sm:col-span-2"><label className="mb-1.5 block text-xs font-bold">{t("Description")}</label><textarea name="description" defaultValue={initial?.description} rows={3} maxLength={2000} className="w-full rounded-xl border border-input bg-card px-3 py-2.5 text-sm outline-none focus:border-primary" data-testid="input-product-description"/></div>
      <label className="flex items-center gap-2 rounded-xl border border-border p-3 text-xs font-semibold"><input name="inStock" type="checkbox" defaultChecked={initial?.inStock !== false} className="accent-primary"/>{t("In stock")}</label><label className="flex items-center gap-2 rounded-xl border border-border p-3 text-xs font-semibold"><input name="featured" type="checkbox" defaultChecked={initial?.featured} className="accent-primary"/>{t("Featured")}</label>
      <div className="mt-2 flex gap-2 sm:col-span-2"><button disabled={pending} className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white disabled:opacity-50" data-testid="button-save-product">{pending && <LoaderCircle className="animate-spin" size={15} />}{t(pending ? "Saving product…" : "Save product")}</button><button type="button" onClick={onClose} className="rounded-full border border-border px-5 py-3 text-sm font-bold" data-testid="button-cancel-product">{t("Cancel")}</button></div>
    </form>
  </div></div>;
}

function Field({ label, name, defaultValue, type = "text", required, min, step }: { label: string; name: string; defaultValue?: string | number; type?: string; required?: boolean; min?: string; step?: string }) {
  const { t } = useLanguage();
  return <label className="block"><span className="mb-1.5 block text-xs font-bold">{t(label)}</span><input name={name} type={type} required={required} min={min} step={step} defaultValue={defaultValue} className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm outline-none focus:border-primary" data-testid={`input-${name}`}/></label>;
}

function OrderCard({ order, pending, onVerify, onMove }: { order: BusinessOrder; pending: boolean; onVerify: (orderId: string, itemId: string, verified: boolean) => void; onMove: (order: BusinessOrder, status: "preparing" | "ready" | "completed") => void }) {
  const { t, formatMoney, formatDate } = useLanguage();
  const allVerified = order.items.every(item => Boolean(item.verifiedAt));
  const nextStatus: "preparing" | "ready" | "completed" | null = order.status === "received" ? "preparing" : order.status === "preparing" && allVerified ? "ready" : order.status === "ready" && order.paymentStatus === "paid" ? "completed" : null;
  return <article className="overflow-hidden rounded-2xl border border-border bg-background/70" data-testid={`card-business-order-${order.id}`}>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3"><div><div className="flex items-center gap-2 text-sm font-extrabold">{t("Order {number}", { number: order.orderNumber })}<span className={`rounded-full px-2 py-1 text-[9px] font-extrabold uppercase ${order.status === "completed" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-primary/10 text-primary"}`}>{t(order.status)}</span></div><div className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground"><Clock3 size={11}/>{formatDate(order.createdAt, { dateStyle: "medium", timeStyle: "short" })}{order.sessionNumber && <span>· {t("Session")} {order.sessionNumber}</span>}</div></div><div className="text-end"><div className="text-sm font-extrabold tabular-nums">{formatMoney(order.total)}</div><div className="mt-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">{t(order.paymentStatus === "pending" ? "Pending payment" : "Paid")}</div></div></div>
     <div className="space-y-1 px-4 py-2">{order.items.map(item => <div key={item.id} className="flex items-center gap-2 border-b border-border/60 py-2 last:border-0"><div className="min-w-0 flex-1"><div className="truncate text-xs font-bold">{item.name}</div><div className="mt-0.5 text-[10px] text-muted-foreground">{item.quantity} × {formatMoney(item.price)} · {t(item.unit)}{hasSavedVariantDetails(item.size,item.color)&&<> · {t("Size {size}",{size:item.size??"One Size"})} · {t("Color")}: {t(item.color??"Original")}</>}</div></div>{item.verifiedAt ? <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300"><Check size={13}/>{t("Verified")}</span> : <button onClick={() => onVerify(order.id, item.id, true)} disabled={pending || order.status === "completed"} className="rounded-full border border-border px-3 py-1.5 text-[10px] font-bold hover:border-primary/50 disabled:opacity-45" data-testid={`button-verify-item-${item.id}`}>{t("Verify item")}</button>}</div>)}</div>
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3"><p className="max-w-md text-[10px] leading-4 text-muted-foreground">{order.paymentStatus === "pending" ? t("Payment remains pending. No payment processing is available in this dashboard.") : t("Payment is marked paid in the order record.")}</p>{nextStatus ? <button onClick={() => onMove(order, nextStatus)} disabled={pending} className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-[11px] font-bold text-white disabled:opacity-45" data-testid={`button-advance-order-${order.id}`}>{t(nextStatus === "preparing" ? "Start preparing" : nextStatus === "ready" ? "Mark ready" : "Complete order")}<ArrowRight size={13}/></button> : <span className="text-[10px] font-semibold text-muted-foreground">{order.status === "preparing" && !allVerified ? t("Verify every item to mark ready.") : order.status === "ready" && order.paymentStatus !== "paid" ? t("Completion is unavailable until payment is marked paid.") : t("No further action available.")}</span>}</div>
  </article>;
}

export function BusinessAdminPage() {
  const { t, formatDate } = useLanguage();
  const auth = useSignedIn();
  const client = useQueryClient();
  const dashboard = useGetBusinessDashboard({ query: { enabled: auth.signedIn, queryKey: getGetBusinessDashboardQueryKey() } });
  const isAdmin = Boolean(auth.signedIn && dashboard.data?.isPlatformAdmin);
  const memberships = useListBusinessMemberships({ query: { enabled: isAdmin, queryKey: getListBusinessMembershipsQueryKey() } });
  const stores = useListStores(undefined, { query: { enabled: isAdmin, queryKey: getListStoresQueryKey() } });
  const assign = useAssignBusinessMembership();
  const remove = useRemoveBusinessMembership();
  const [storeId, setStoreId] = useState("");
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<"owner" | "staff">("staff");
  const [notice, setNotice] = useState<Notice | null>(null);
   if (!auth.ready) return <div className="w-full"><Skeleton rows={2}/></div>;
  if (!auth.signedIn) return <SignInRequired/>;
   if (dashboard.isLoading) return <div className="w-full"><Skeleton rows={3}/></div>;
   if (dashboard.isError) return <div className="w-full"><QueryProblem retry={() => void dashboard.refetch()}/></div>;
   if (!isAdmin) return <div className="w-full"><Surface className="px-6 py-14 text-center"><div className="mx-auto grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground"><ShieldCheck size={21}/></div><h1 className="mt-4 text-xl font-extrabold">{t("Administrator access required")}</h1><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">{t("This page is reserved for platform administrators. Store access is assigned centrally.")}</p><Link href="/business" className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-white">{t("Back to business dashboard")}<ArrowRight size={15}/></Link></Surface></div>;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setNotice(null);
    if (!storeId || !userId.trim()) { setNotice({ tone: "error", text: "Choose a store and enter a Supabase user ID." }); return; }
    assign.mutate({ data: { storeId, userId: userId.trim(), role } }, {
      onSuccess: () => { setUserId(""); setNotice({ tone: "success", text: "Store membership assigned." }); void client.invalidateQueries({ queryKey: getListBusinessMembershipsQueryKey() }); void client.invalidateQueries({ queryKey: getGetBusinessDashboardQueryKey() }); },
      onError: () => setNotice({ tone: "error", text: "Membership could not be assigned. Check the Supabase Auth user ID and retry." }),
    });
  };
  const deleteMembership = (membership: BusinessMembership) => {
    if (!window.confirm(t("Remove {user} from {store}?", { user: membership.userId, store: membership.storeName }))) return;
    remove.mutate({ membershipId: membership.id }, {
      onSuccess: () => { setNotice({ tone: "success", text: "Membership removed." }); void client.invalidateQueries({ queryKey: getListBusinessMembershipsQueryKey() }); void client.invalidateQueries({ queryKey: getGetBusinessDashboardQueryKey() }); },
      onError: () => setNotice({ tone: "error", text: "Membership could not be removed." }),
    });
  };
   return <div className="w-full">
    <PageHeading kicker="Platform controls" title="Store access, assigned." description="Grant TAPOUT business access to a specific Supabase Auth user ID. Membership is administrator-assigned; users cannot claim a store role themselves."/>
    <Feedback notice={notice}/>
    <div className="grid gap-6 xl:grid-cols-[.82fr_1.18fr]">
      <Surface className="h-fit p-5 sm:p-7"><div className="mb-5 flex items-start gap-3"><div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary"><UserRound size={19}/></div><div><h2 className="font-extrabold">{t("Assign store access")}</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">{t("Use the exact Supabase Auth user ID.")}</p></div></div>
        {stores.isError ? <InlineError retry={() => void stores.refetch()}/> : <form onSubmit={submit} className="space-y-4">
          <label className="block"><span className="mb-1.5 block text-xs font-bold">{t("Store")}</span><div className="relative"><select required value={storeId} onChange={e => setStoreId(e.target.value)} className="h-12 w-full appearance-none rounded-xl border border-input bg-background px-3 pe-9 text-sm outline-none focus:border-primary" data-testid="select-membership-store"><option value="">{t(stores.isLoading ? "Loading stores…" : "Select a store")}</option>{(stores.data ?? []).map(store => <option key={store.id} value={store.id}>{t(store.name)} · {t(store.location)}</option>)}</select><ChevronDown className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={15}/></div></label>
          <label className="block"><span className="mb-1.5 block text-xs font-bold">{t("Supabase Auth user ID")}</span><input required value={userId} onChange={event => setUserId(event.target.value)} placeholder={t("UUID from Supabase Auth")} className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm outline-none focus:border-primary" data-testid="input-supabase-user-id"/></label>
          <label className="block"><span className="mb-1.5 block text-xs font-bold">{t("Store role")}</span><select value={role} onChange={e => setRole(e.target.value as "owner" | "staff")} className="h-12 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus:border-primary" data-testid="select-membership-role"><option value="staff">{t("staff")}</option><option value="owner">{t("owner")}</option></select></label>
          <button disabled={assign.isPending || stores.isLoading || !stores.data?.length} className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white disabled:opacity-50" data-testid="button-assign-membership">{assign.isPending ? <LoaderCircle className="animate-spin" size={15} /> : <Plus size={15} />}{t(assign.isPending ? "Assigning access…" : "Assign membership")}</button>
        </form>}
        <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] leading-5 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200"><ShieldCheck className="mb-1 inline" size={14}/> {t("Owners can manage products. Owners and staff can process order preparation and item verification.")}</div>
      </Surface>
      <Surface className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border p-5 sm:px-6"><div><h2 className="flex items-center gap-2 font-extrabold"><Users size={18} className="text-primary"/>{t("Current memberships")}</h2><p className="mt-1 text-xs text-muted-foreground">{t("Review who currently has access to each store.")}</p></div><span className="rounded-full bg-muted px-3 py-1.5 text-[10px] font-bold text-muted-foreground">{t("{count} members", { count: memberships.data?.length ?? 0 })}</span></div>
        <div className="p-4 sm:p-6">{memberships.isLoading ? <Skeleton rows={4}/> : memberships.isError ? <InlineError retry={() => void memberships.refetch()}/> : !memberships.data?.length ? <MiniEmpty icon={<Users size={19}/>} title="No memberships assigned." body="Use the form to give a store owner or staff member access."/> :
          <div className="space-y-2">{memberships.data.map(membership => <article key={membership.id} className="flex flex-col gap-3 rounded-2xl border border-border p-4 sm:flex-row sm:items-center" data-testid={`row-membership-${membership.id}`}><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-secondary-foreground"><UserRound size={17}/></div><div className="min-w-0 flex-1"><div className="break-all text-sm font-bold">{membership.userId}</div><div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground"><span className="font-semibold text-foreground">{t(membership.storeName)}</span><span>·</span><span>{t(membership.role)}</span><span>·</span><span>{t("Added {date}", { date: formatDate(membership.createdAt, { dateStyle: "medium" }) })}</span></div></div><button onClick={() => deleteMembership(membership)} disabled={remove.isPending} className="inline-flex items-center justify-center gap-1.5 self-end rounded-full border border-border px-3 py-2 text-[11px] font-bold text-muted-foreground hover:border-rose-300 hover:text-rose-700 disabled:opacity-50 sm:self-auto" data-testid={`button-remove-membership-${membership.id}`}><Trash2 size={13}/>{t("Remove access")}</button></article>)}</div>}
        </div>
      </Surface>
    </div>
   </div>;
}
