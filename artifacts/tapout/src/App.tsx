import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type MouseEvent as ReactMouseEvent } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ClerkProvider, Show, SignIn, SignUp, useClerk, useUser } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/react/internal';
import { shadcn } from '@clerk/themes';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Check, Clock3, Heart, MapPin, Menu, Minus, Moon,
  PackageCheck, Plus, Search, ShieldCheck, ShoppingBag, ShoppingCart, Sparkles, Sun, X,
  LogOut, ReceiptText, UserRound, QrCode, Activity, CheckCircle2,
} from 'lucide-react';
import { Link, Redirect, Route, Router as WouterRouter, Switch, useLocation, useParams } from 'wouter';
import {
  useAddCartItem, useCheckout, useClearCart, useGetCart, useGetOrder, useGetProduct,
  useGetShoppingSummary, useGetStore, useListFavorites, useListOrders, useListProducts,
  useListStores, useRemoveCartItem, useSelectCartStore, useToggleFavorite,
  useUpdateCartItem, getGetCartQueryKey, getGetShoppingSummaryQueryKey, getListFavoritesQueryKey,
  getListOrdersQueryKey, getGetOrderQueryKey, getGetStoreQueryKey, getGetProductQueryKey,
} from '@workspace/api-client-react';
import type { Product, Store } from '@workspace/api-client-react';
import NotFound from '@/pages/not-found';
import './index.css';

const queryClient = new QueryClient();
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const clerkPubKey = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const stripBase = (path: string) => basePath && path.startsWith(basePath) ? path.slice(basePath.length) || '/' : path;
const money = (amount: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
const QrCamera = lazy(() => import('@/components/qr-camera'));

function ThemeToggle() {
  const [dark, setDark] = useState(() => localStorage.getItem('tapout-theme') === 'dark');
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('tapout-theme', dark ? 'dark' : 'light');
    window.dispatchEvent(new Event('tapout-theme-change'));
  }, [dark]);
  useEffect(() => {
    const syncTheme = () => setDark(localStorage.getItem('tapout-theme') === 'dark');
    window.addEventListener('tapout-theme-change', syncTheme);
    window.addEventListener('storage', syncTheme);
    return () => {
      window.removeEventListener('tapout-theme-change', syncTheme);
      window.removeEventListener('storage', syncTheme);
    };
  }, []);
  return <button className="grid size-10 place-items-center rounded-full border border-border bg-card text-foreground transition hover:border-primary/40" onClick={() => setDark(!dark)} aria-label="Toggle theme" data-testid="button-theme-toggle">{dark ? <Sun size={17}/> : <Moon size={17}/>}</button>;
}

function Brand() {
  return <Link href="/" className="flex items-center gap-2.5" data-testid="link-tapout-home"><span className="tapout-mark" aria-hidden="true"/><span className="text-[17px] font-extrabold tracking-[-.06em]">TAPOUT<span className="ml-1 text-primary">.</span></span></Link>;
}

function ProtectedCartBadge() {
  const summary = useGetShoppingSummary();
  return <span className="absolute -right-1 -top-1 grid min-w-[17px] h-[17px] place-items-center rounded-full bg-cyan-400 px-1 text-[9px] font-bold text-slate-950" data-testid="text-cart-count">{summary.data?.cartCount ?? 0}</span>;
}

function Header() {
  const [menuOpen, setMenuOpen] = useState(false);
  const navItems = [['Stores', '/stores'], ['Scan', '/scan'], ['Bags', '/bags'], ['How it works', '/#how-it-works'], ['For businesses', '/#businesses']];
  return <>
    <header className="sticky top-0 z-30 border-b border-border/70 bg-background/90 backdrop-blur-xl">
      <div className="shell flex h-[72px] items-center justify-between">
        <div className="flex items-center gap-7"><Brand/><nav className="hidden items-center gap-5 lg:flex">{navItems.map(([name,path])=><Link key={path} href={path} className="text-[13px] font-semibold text-muted-foreground transition hover:text-foreground" data-testid={`link-nav-${name.toLowerCase().replaceAll(' ','-')}`}>{name}</Link>)}</nav></div>
        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-6 md:flex"><Show when="signed-in"><Link href="/purchases" className="text-[13px] font-semibold text-muted-foreground hover:text-foreground" data-testid="link-nav-purchases">Purchases</Link></Show></div>
          <ThemeToggle/>
          <Show when="signed-out"><Link href="/sign-in" className="hidden rounded-full px-4 py-2 text-[13px] font-bold text-foreground hover:bg-muted sm:inline-flex" data-testid="link-sign-in">Sign in</Link><Link href="/sign-up" className="rounded-full bg-primary px-4 py-2.5 text-[13px] font-bold text-white shadow-sm transition hover:bg-blue-700" data-testid="link-create-account">Get started</Link></Show>
          <Show when="signed-in"><Link href="/favorites" className="grid size-10 place-items-center rounded-full border border-border bg-card text-foreground transition hover:border-primary/40 hover:text-primary" aria-label="Open favorites" data-testid="link-favorites-header"><Heart size={17}/></Link><Link href="/cart" className="relative grid size-10 place-items-center rounded-full bg-primary text-white transition hover:bg-blue-700" aria-label="Open cart" data-testid="link-cart-header"><ShoppingBag size={17}/><ProtectedCartBadge/></Link><Link href="/profile" className="ml-1 grid size-9 place-items-center rounded-full border border-border bg-card text-primary" aria-label="Profile" data-testid="link-profile-header"><UserRound size={17}/></Link></Show>
          <button onClick={()=>setMenuOpen(!menuOpen)} className="grid size-10 place-items-center rounded-full border border-border lg:hidden" aria-label={menuOpen?"Close navigation":"Open navigation"} data-testid="button-mobile-menu">{menuOpen?<X size={18}/>:<Menu size={18}/>}</button>
        </div>
      </div>
      {menuOpen&&<div className="shell grid gap-1 border-t border-border py-3 lg:hidden">{[...navItems,['Purchases','/purchases'],['Saved','/favorites'],['Profile','/profile']].map(([n,p])=><Link key={p} href={p} onClick={()=>setMenuOpen(false)} className="rounded-xl px-3 py-3 text-sm font-semibold hover:bg-muted" data-testid={`link-mobile-${n.toLowerCase().replaceAll(' ','-')}`}>{n}</Link>)}</div>}
    </header>
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 pb-[env(safe-area-inset-bottom)] pt-2 backdrop-blur-lg md:hidden">
      <nav className="mx-auto flex max-w-xl items-center justify-around">{[['Explore','/','search'],['Stores','/stores','shops'],['Cart','/cart','cart'],['Saved','/favorites','heart'],['Profile','/profile','profile']].map(([n,p,icon])=><Link key={p} href={p} className="flex min-w-14 flex-col items-center gap-1 py-1 text-[10px] font-semibold text-muted-foreground" data-testid={`link-bottom-${n.toLowerCase()}`}><span className="relative">{icon==='cart'?<><ShoppingCart size={19}/><Show when="signed-in"><ProtectedCartBadge/></Show></>:icon==='heart'?<Heart size={19}/>:icon==='profile'?<UserRound size={19}/>:icon==='shops'?<ShoppingBag size={19}/>:<Search size={19}/>}</span>{n}</Link>)}</nav>
    </div>
  </>;
}

function PageFrame({ children }: {children: ReactNode}) { return <><Header/><main className="shell mobile-safe-bottom min-h-[calc(100dvh-73px)] pb-20 pt-10 md:pt-14">{children}</main><Footer/></>; }
function Footer() { return <footer className="border-t border-border py-8"><div className="shell flex flex-col justify-between gap-4 text-xs text-muted-foreground sm:flex-row"><div className="flex items-center gap-2"><span className="tapout-mark scale-[.72]"/><span className="font-bold tracking-tight text-foreground">TAPOUT</span><span className="mx-1">·</span>Shop. Pay. Go.</div><span>Fast checkout. Clear receipts. Every time.</span></div></footer>; }
function PageTitle({ eyebrow, title, body }: {eyebrow:string;title:string;body?:string}) { return <div className="mb-8 reveal"><div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-primary"><span className="h-px w-5 bg-cyan-400"/>{eyebrow}</div><h1 className="text-3xl font-extrabold tracking-[-.055em] md:text-[42px]">{title}</h1>{body&&<p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">{body}</p>}</div>; }
function LoadingGrid() { return <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{[1,2,3,4,5,6].map(i=><div key={i} className="overflow-hidden rounded-3xl border border-border bg-card"><div className="h-48 animate-pulse bg-muted"/><div className="space-y-3 p-5"><div className="h-4 w-2/3 animate-pulse rounded bg-muted"/><div className="h-3 w-1/2 animate-pulse rounded bg-muted"/></div></div>)}</div>; }
function ErrorState({ retry }: {retry:()=>void}) { return <div className="rounded-3xl border border-border bg-card px-6 py-14 text-center"><div className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/40"><X size={20}/></div><h3 className="font-bold">That didn’t load</h3><p className="mt-2 text-sm text-muted-foreground">Give it another try in a moment.</p><button onClick={retry} className="mt-5 rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-white" data-testid="button-retry">Try again</button></div>; }
function EmptyState({ title, text, action, href='/stores' }: {title:string;text:string;action:string;href?:string}) { return <div className="rounded-[28px] border border-dashed border-border bg-card/70 px-6 py-16 text-center"><div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-secondary text-primary"><ShoppingBag size={22}/></div><h3 className="text-lg font-bold">{title}</h3><p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">{text}</p><Link href={href} className="mt-6 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white" data-testid="link-empty-action">{action}<ArrowRight size={15}/></Link></div>; }

function StoreCard({ store, featured=false }: {store:Store;featured?:boolean}) {
  const toggle=useToggleFavorite();const client=useQueryClient();
  const onSave=(event:ReactMouseEvent)=>{event.preventDefault();event.stopPropagation();toggle.mutate({data:{targetType:'store',targetId:store.id}},{onSuccess:()=>{client.invalidateQueries({queryKey:getListFavoritesQueryKey()});client.invalidateQueries({queryKey:getGetShoppingSummaryQueryKey()});}});};
  return <article className={`group relative flex min-h-[245px] flex-col justify-between overflow-hidden rounded-[26px] border border-border bg-card p-5 card-lift ${featured?'md:min-h-[300px]':''}`} data-testid={`card-store-${store.id}`}>
    <div className="absolute inset-0 opacity-[.28] transition group-hover:opacity-[.38]" style={{backgroundImage:`linear-gradient(135deg, transparent 20%, #22d3ee 100%), url("${store.imageUrl}")`,backgroundSize:'cover',backgroundPosition:'center'}}/>
    <div className="absolute inset-0 bg-gradient-to-t from-background via-background/55 to-background/10"/>
    <Link href={`/stores/${store.id}`} className="absolute inset-0 z-10 rounded-[inherit]" aria-label={`Browse ${store.name}`} data-testid={`link-store-${store.id}`}/>
    <div className="pointer-events-none relative z-20 flex items-start justify-between"><span className="grid size-12 place-items-center rounded-2xl border border-white/50 bg-white/80 text-sm font-extrabold text-primary shadow-sm dark:border-white/10 dark:bg-slate-900/70">{store.logoText||store.name.slice(0,2).toUpperCase()}</span><div className="flex items-center gap-2"><span className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${store.status==='supported'?'bg-cyan-100 text-cyan-900 dark:bg-cyan-950 dark:text-cyan-200':'bg-muted text-muted-foreground'}`}>{store.status==='supported'?'TAPOUT READY':'COMING SOON'}</span><Show when="signed-in"><button onClick={onSave} className="pointer-events-auto grid size-9 place-items-center rounded-full border border-border bg-background/90 text-muted-foreground hover:text-primary" aria-label="Save shop" data-testid={`button-favorite-store-${store.id}`}><Heart size={15}/></button></Show></div></div>
    <div className="relative z-20 pointer-events-none"><div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.15em] text-primary">{store.category}<span className="h-1 w-1 rounded-full bg-cyan-400"/>{store.rating?`★ ${store.rating}`:'Neighborhood pick'}</div><h3 className="text-xl font-extrabold tracking-tight">{store.name}</h3><p className="mt-2 line-clamp-2 max-w-sm text-xs leading-5 text-muted-foreground">{store.description}</p><div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3 text-[11px] text-muted-foreground"><span className="flex items-center gap-1"><MapPin size={12}/>{store.location}</span><span>{store.productCount??0} products <ArrowRight className="ml-1 inline transition group-hover:translate-x-1" size={13}/></span></div></div>
  </article>;
}

function ProductCard({ product }: {product:Product}) {
  const toggle = useToggleFavorite();
  const client = useQueryClient();
  const updateFavorite = () => toggle.mutate({data:{targetType:'product',targetId:product.id}},{onSuccess:()=>{client.invalidateQueries({queryKey:getListFavoritesQueryKey()});client.invalidateQueries({queryKey:getGetShoppingSummaryQueryKey()});}});
  return <article className="group overflow-hidden rounded-[24px] border border-border bg-card card-lift" data-testid={`card-product-${product.id}`}>
    <Link href={`/products/${product.id}`} className="product-image relative flex h-48 items-center justify-center overflow-hidden" data-testid={`link-product-${product.id}`}><img src={product.imageUrl} alt={product.name} className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" onError={e=>{(e.currentTarget as HTMLImageElement).style.display='none'}}/><span className="absolute left-3 top-3 rounded-full bg-background/90 px-3 py-1 text-[10px] font-bold text-muted-foreground">{product.category}</span>{product.featured&&<span className="absolute right-3 top-3 rounded-full bg-cyan-300 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-wide text-slate-950">Staff pick</span>}</Link>
    <div className="p-4"><div className="flex items-start justify-between gap-2"><Link href={`/products/${product.id}`} className="font-bold leading-5 tracking-tight hover:text-primary" data-testid={`text-product-name-${product.id}`}>{product.name}</Link><Show when="signed-in"><button onClick={updateFavorite} disabled={toggle.isPending} className="grid size-8 shrink-0 place-items-center rounded-full border border-border text-muted-foreground transition hover:border-primary hover:text-primary" aria-label="Save product" data-testid={`button-favorite-product-${product.id}`}><Heart size={15}/></button></Show><Show when="signed-out"><Link href="/sign-in" className="grid size-8 shrink-0 place-items-center rounded-full border border-border text-muted-foreground" aria-label="Sign in to save product" data-testid={`link-favorite-product-${product.id}`}><Heart size={15}/></Link></Show></div><p className="mt-1 text-xs text-muted-foreground">{product.unit}</p><div className="mt-4 flex items-center justify-between"><span className="text-lg font-extrabold tracking-tight" data-testid={`text-price-${product.id}`}>{money(product.price)}</span><AddButton product={product}/></div></div>
  </article>;
}

function AddButton({product}: {product:Product}) {
  return <><Show when="signed-in"><CartAddAction product={product}/></Show><Show when="signed-out"><Link href="/sign-in" className="grid size-9 place-items-center rounded-full bg-primary text-white transition hover:bg-blue-700" aria-label="Sign in to add to cart" data-testid={`button-add-product-${product.id}`}><Plus size={17}/></Link></Show></>;
}
function CartAddAction({product}: {product:Product}) {
  const add = useAddCartItem(); const select = useSelectCartStore(); const clear = useClearCart();
  const cart = useGetCart(); const client=useQueryClient();
  const [added,setAdded]=useState(false);
  const addItem=async()=>{
    if(cart.data?.storeId && cart.data.storeId!==product.storeId && (cart.data.items?.length??0)>0) {
      if(!window.confirm('Your cart contains items from another shop. Replace that cart with this shop?')) return;
      await clear.mutateAsync();
      await select.mutateAsync({data:{storeId:product.storeId}});
    } else if(cart.data?.storeId!==product.storeId) await select.mutateAsync({data:{storeId:product.storeId}});
    await add.mutateAsync({data:{productId:product.id,quantity:1}});
    await Promise.all([client.invalidateQueries({queryKey:getGetCartQueryKey()}),client.invalidateQueries({queryKey:getGetShoppingSummaryQueryKey()})]);
    setAdded(true);window.setTimeout(()=>setAdded(false),1300);
  };
  return <button onClick={()=>void addItem()} disabled={add.isPending||select.isPending||clear.isPending||product.inStock===false} className="grid size-9 place-items-center rounded-full bg-primary text-white transition hover:bg-blue-700 disabled:opacity-50" aria-label="Add to cart" data-testid={`button-add-product-${product.id}`}>{added?<Check size={16}/>:<Plus size={17}/>}</button>;
}

function HomePage() {
  const stores=useListStores();
  const best=(stores.data??[]).filter(s=>s.status==='supported').slice(0,3);
  const storeCategories=[...new Set((stores.data??[]).filter(s=>s.status==='supported').map(s=>s.category))];
  return <PageFrame>
    <section className="relative mb-16 overflow-hidden rounded-[32px] border border-border bg-[#edf5ff] px-6 py-10 dark:bg-[#102238] sm:px-10 md:mb-20 md:px-14 md:py-14 hero-grid">
      <div className="absolute -right-12 -top-20 size-72 rounded-full border-[1px] border-primary/15 md:right-20 md:top-[-130px] md:size-[450px]"/><div className="absolute right-12 top-16 size-40 rounded-full border border-cyan-400/30 md:right-56 md:top-24 md:size-64"/>
      <div className="relative max-w-[610px] reveal"><div className="mb-6 inline-flex items-center gap-2 rounded-full border border-primary/15 bg-background/80 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.16em] text-primary"><span className="size-1.5 rounded-full bg-cyan-400"/>A smarter way through the store</div><h1 className="text-[42px] font-extrabold leading-[1.04] tracking-[-.075em] sm:text-6xl md:text-[72px]">Shopping Has<br/><span className="text-primary">a New Way.</span></h1><p className="mt-6 max-w-md text-sm leading-6 text-muted-foreground md:text-base">Discover participating stores, add what you need to your in-app basket, and check out without waiting in a traditional cashier line. Your digital invoice stays with you.</p><div className="mt-8 flex flex-wrap gap-3"><Link href="/stores" className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3.5 text-sm font-bold text-white shadow-md shadow-blue-700/15 transition hover:-translate-y-0.5 hover:bg-blue-700" data-testid="link-explore-stores">Start Shopping<ArrowRight size={16}/></Link><Link href="/#how-it-works" className="rounded-full border border-border bg-background/80 px-6 py-3.5 text-sm font-bold hover:border-primary/50" data-testid="link-how-it-works-hero">How It Works</Link></div></div>
      <div className="relative mt-10 grid max-w-lg grid-cols-3 gap-2 reveal reveal-delay-2 md:absolute md:bottom-12 md:right-12 md:mt-0"><div className="col-span-3 mb-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.17em] text-muted-foreground"><span className="size-1.5 rounded-full bg-cyan-400"/>Built for the real world</div>{[['01','Find your shop'],['02','Tap in your basket'],['03','Shop. Pay. Go.']].map(([n,t])=><div key={n} className="rounded-2xl border border-border/80 bg-background/85 p-3 backdrop-blur"><span className="font-mono text-[10px] text-primary">{n}</span><p className="mt-2 text-[10px] font-bold leading-4 sm:text-xs">{t}</p></div>)}</div>
    </section>
    <section className="mb-12 flex items-end justify-between gap-4"><div><div className="mb-2 text-[10px] font-bold uppercase tracking-[.18em] text-primary">Find your next stop</div><h2 className="text-2xl font-extrabold tracking-[-.05em] md:text-3xl">Local shops, ready when you are.</h2></div><Link href="/stores" className="hidden items-center gap-2 text-xs font-bold text-primary sm:flex" data-testid="link-view-all-stores">All stores<ArrowRight size={14}/></Link></section>
    {stores.isLoading?<LoadingGrid/>:stores.isError?<ErrorState retry={()=>void stores.refetch()}/>:best.length?<div className="grid gap-5 md:grid-cols-3">{best.map(s=><StoreCard key={s.id} store={s} featured/>)}</div>:<EmptyState title="Your neighborhood is next" text="Participating shops will appear here as they join TAPOUT." action="Browse directory"/>}
    {storeCategories.length>0&&<section className="my-14"><div className="mb-4 text-[10px] font-bold uppercase tracking-[.18em] text-primary">Explore by category</div><div className="flex flex-wrap gap-3">{storeCategories.map(category=><Link key={category} href={`/stores?category=${encodeURIComponent(category)}`} className="rounded-full border border-border bg-card px-5 py-3 text-sm font-bold transition hover:border-primary/50 hover:text-primary" data-testid={`link-store-category-${category.toLowerCase().replaceAll(' ','-')}`}>{category}<ArrowRight className="ml-2 inline" size={14}/></Link>)}</div></section>}
    <section id="how-it-works" className="my-16 scroll-mt-28 md:my-24"><div className="mb-7"><div className="mb-2 text-[10px] font-bold uppercase tracking-[.18em] text-primary">How it works</div><h2 className="text-3xl font-extrabold tracking-[-.055em] md:text-4xl">Three steps. No queue.</h2></div><div className="grid gap-4 md:grid-cols-3">{[['01','Choose a store','Find a participating shop and open its catalog directly in TAPOUT.'],['02','Build your basket','Add products from one store at a time and review the live total.'],['03','Keep your receipt','Submit your order in-app and find its digital invoice in Purchases.']].map(([number,title,copy])=><article key={number} className="rounded-[24px] border border-border bg-card p-6"><span className="font-mono text-xs font-bold text-primary">{number}</span><h3 className="mt-5 text-lg font-extrabold">{title}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{copy}</p></article>)}</div></section>
    <section id="businesses" className="my-16 scroll-mt-28 grid gap-5 md:my-24 md:grid-cols-[1.1fr_.9fr]"><div className="rounded-[28px] bg-[#102b4a] p-7 text-white md:p-10"><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-cyan-300"><ShieldCheck size={15}/>Why choose TAPOUT</div><h2 className="mt-5 max-w-md text-3xl font-extrabold leading-tight tracking-[-.055em] md:text-4xl">Know what’s happening at every step.</h2><p className="mt-4 max-w-md text-sm leading-6 text-blue-100/75">One store per basket, clear totals before checkout, and order history with a digital invoice. Payments remain pending until a future payment integration is added.</p><Link href="/stores" className="mt-7 inline-flex items-center gap-2 text-sm font-bold text-cyan-300" data-testid="link-why-stores">See participating shops<ArrowRight size={15}/></Link></div><div className="flex flex-col justify-between rounded-[28px] border border-border bg-card p-7 md:p-9"><Sparkles className="text-primary" size={22}/><div><div className="font-mono text-[10px] tracking-[.16em] text-muted-foreground">TAPOUT / 001</div><h3 className="mt-3 text-2xl font-extrabold tracking-tight">For stores ready<br/>to move forward.</h3><p className="mt-3 text-sm leading-6 text-muted-foreground">Bring your shop into a faster, more connected customer experience.</p><a href="mailto:partners@tapout.app?subject=Join%20TAPOUT" className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-700" data-testid="link-join-tapout">Join TAPOUT<ArrowRight size={15}/></a></div></div></section>
  </PageFrame>;
}

function StoresPage() {
  const [search,setSearch]=useState('');const [category,setCategory]=useState(()=>new URLSearchParams(window.location.search).get('category')??'');
  const params=useMemo(()=>({search:search||undefined,category:category||undefined}),[search,category]);
  const stores=useListStores(params);
  const categories=[...new Set((stores.data??[]).map(s=>s.category))];
  return <PageFrame><PageTitle eyebrow="Store directory" title="Your next stop starts here." body="Search participating neighborhood shops and see what’s in store before you arrive."/>
    <div className="mb-7 flex flex-col gap-3 sm:flex-row"><label className="flex flex-1 items-center gap-3 rounded-2xl border border-border bg-card px-4"><Search size={17} className="text-muted-foreground"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search shops or neighborhoods" className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" data-testid="input-store-search"/></label><div className="flex items-center gap-2 overflow-x-auto scrollbar-none"><button onClick={()=>setCategory('')} className={`whitespace-nowrap rounded-full px-4 py-2.5 text-xs font-bold ${!category?'bg-primary text-white':'border border-border bg-card text-muted-foreground'}`} data-testid="button-category-all">All shops</button>{categories.map(c=><button key={c} onClick={()=>setCategory(c)} className={`whitespace-nowrap rounded-full px-4 py-2.5 text-xs font-bold ${category===c?'bg-primary text-white':'border border-border bg-card text-muted-foreground'}`} data-testid={`button-category-${c.toLowerCase().replaceAll(' ','-')}`}>{c}</button>)}</div></div>
    {stores.isLoading?<LoadingGrid/>:stores.isError?<ErrorState retry={()=>void stores.refetch()}/>:stores.data?.length?<div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{stores.data.map(s=><StoreCard key={s.id} store={s}/>)}</div>:<EmptyState title="No shops match that search" text="Try a different name, area, or category." action="Clear filters" href="/stores"/>}
  </PageFrame>;
}

function findStoreFromQr(value: string, stores: Store[]) {
  const raw = value.trim();
  const direct = stores.find((store) => store.id === raw);
  if (direct) return direct.id;
  let candidate = "";
  try {
    const url = new URL(raw, window.location.origin);
    candidate =
      url.searchParams.get("storeId") ??
      url.searchParams.get("store") ??
      url.pathname.match(/\/stores\/([^/]+)/)?.[1] ??
      (url.protocol === "tapout:" && url.hostname === "store"
        ? url.pathname.split("/").filter(Boolean)[0]
        : "");
  } catch {
    candidate = "";
  }
  try {
    const decoded = decodeURIComponent(candidate || "");
    return stores.find((store) => store.id === decoded)?.id ?? "";
  } catch {
    return "";
  }
}

function QRScannerPage() {
  const stores = useListStores();
  const [qrValue, setQrValue] = useState("");
  const [storeId, setStoreId] = useState("");
  const [message, setMessage] = useState("");
  const handleScan = useCallback(
    (value: string) => {
      setQrValue(value);
      const match = findStoreFromQr(value, stores.data ?? []);
      setStoreId(match);
      setMessage(
        match
          ? ""
          : "That code is not connected to a TAPOUT store. Choose a store manually instead.",
      );
    },
    [stores.data],
  );
  const onManualSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    handleScan(qrValue);
  };
  const store = stores.data?.find((item) => item.id === storeId);

  return (
    <PageFrame>
      <PageTitle
        eyebrow="Store check-in"
        title="Scan a store QR code."
        body="Use a participating store’s TAPOUT code to identify it, or choose a store from the directory without scanning."
      />
      {stores.isError ? (
        <ErrorState retry={() => void stores.refetch()} />
      ) : stores.isLoading ? (
        <div className="h-64 animate-pulse rounded-3xl bg-muted" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.1fr_.9fr]">
          <section className="space-y-4">
            {!store && (
              <Suspense fallback={<div className="aspect-video animate-pulse rounded-[24px] bg-slate-950" />}>
                <QrCamera onScan={handleScan} />
              </Suspense>
            )}
            <form
              onSubmit={onManualSubmit}
              className="rounded-[24px] border border-border bg-card p-5"
            >
              <label
                htmlFor="qr-code-data"
                className="text-sm font-bold"
              >
                Paste QR code data
              </label>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  id="qr-code-data"
                  value={qrValue}
                  onChange={(event) => setQrValue(event.target.value)}
                  placeholder="Store ID or TAPOUT store link"
                  className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary"
                  data-testid="input-qr-code-data"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white"
                  data-testid="button-lookup-qr-code"
                >
                  Find store
                </button>
              </div>
              {message && (
                <p
                  className="mt-3 text-sm text-amber-700 dark:text-amber-300"
                  role="status"
                  data-testid="status-qr-lookup"
                >
                  {message}
                </p>
              )}
            </form>
          </section>
          <aside className="rounded-[24px] border border-border bg-secondary/40 p-6">
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em] text-primary">
              <QrCode size={15} />
              Manual alternative
            </div>
            <h2 className="mt-4 text-xl font-extrabold">Choose a store directly.</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              QR scanning is optional. Browse participating stores and open a
              catalog at any time.
            </p>
            <Link
              href="/stores"
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white"
              data-testid="link-manual-store-directory"
            >
              Browse stores <ArrowRight size={15} />
            </Link>
          </aside>
          {store && (
            <div className="lg:col-span-2">
              <div className="flex flex-col gap-5 rounded-[26px] border border-border bg-card p-5 sm:flex-row sm:items-center">
                <img
                  src={store.imageUrl}
                  alt=""
                  className="h-40 w-full rounded-2xl object-cover sm:w-52"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold uppercase tracking-[.18em] text-primary">
                    {store.status === "supported" ? "TAPOUT ready" : "Coming soon"}
                  </div>
                  <h2 className="mt-2 text-xl font-extrabold">{store.name}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {store.category} · {store.location}
                  </p>
                </div>
                {store.status === "supported" ? (
                  <>
                    <Show when="signed-in">
                      <SelectStoreAction store={store} />
                    </Show>
                    <Show when="signed-out">
                      <Link
                        href={`/stores/${store.id}`}
                        className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white"
                        data-testid="link-scan-store-browse"
                      >
                        Browse this store <ArrowRight size={15} />
                      </Link>
                    </Show>
                  </>
                ) : (
                  <span className="rounded-full bg-muted px-4 py-2 text-xs font-bold text-muted-foreground">
                    Not accepting shopping sessions yet
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </PageFrame>
  );
}

function SelectStoreAction({ store }: { store: Store }) {
  const cart = useGetCart();
  const select = useSelectCartStore();
  const clear = useClearCart();
  const client = useQueryClient();
  const [, setLocation] = useLocation();
  const [error, setError] = useState("");

  const selectStore = async () => {
    setError("");
    try {
      const currentCart = cart.data;
      if (
        currentCart?.storeId &&
        currentCart.storeId !== store.id &&
        currentCart.items.length > 0
      ) {
        if (
          !window.confirm(
            "Your active bag has items from another store. Clear it and start a bag for this store?",
          )
        ) {
          return;
        }
        await clear.mutateAsync();
      }
      await select.mutateAsync({ data: { storeId: store.id } });
      await Promise.all([
        client.invalidateQueries({ queryKey: getGetCartQueryKey() }),
        client.invalidateQueries({ queryKey: getGetShoppingSummaryQueryKey() }),
      ]);
      setLocation(`/stores/${store.id}`);
    } catch {
      setError("The store session could not be selected. Please try again.");
    }
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <button
        onClick={() => void selectStore()}
        disabled={cart.isLoading || select.isPending || clear.isPending}
        className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white disabled:opacity-50"
        data-testid="button-select-store-session"
      >
        {select.isPending ? "Starting bag…" : "Start shopping here"}
        <ArrowRight size={15} />
      </button>
      {error && (
        <p className="text-xs text-red-600" role="status" data-testid="status-scan-select-error">
          {error}
        </p>
      )}
    </div>
  );
}

function StorePage() {
  const {storeId=''}=useParams(); const store=useGetStore(storeId,{query:{queryKey:getGetStoreQueryKey(storeId),enabled:!!storeId}});const [search,setSearch]=useState('');const [category,setCategory]=useState('');const [sort,setSort]=useState<'featured'|'price-asc'|'price-desc'|'name'>('featured');
  const catalog=useListProducts({storeId});const categories=[...new Set((catalog.data??[]).map(product=>product.category))];
  const params=useMemo(()=>({storeId,search:search||undefined,category:category||undefined,sort}),[storeId,search,category,sort]);
  const products=useListProducts(params);
  return <PageFrame>{store.isLoading?<div className="h-72 animate-pulse rounded-3xl bg-muted"/>:store.isError||!store.data?<ErrorState retry={()=>void store.refetch()}/>:<>
      <div className="relative mb-10 overflow-hidden rounded-[30px] border border-border bg-card p-7 md:p-10"><div className="absolute inset-0 opacity-10" style={{backgroundImage:`url("${store.data.imageUrl}")`,backgroundPosition:'center',backgroundSize:'cover'}}/><div className="absolute inset-0 bg-gradient-to-r from-background via-background/90 to-background/35"/><div className="relative max-w-2xl"><Link href="/stores" className="mb-5 inline-flex items-center gap-2 text-xs font-bold text-muted-foreground hover:text-primary" data-testid="link-back-stores"><ArrowLeft size={14}/>All shops</Link><div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.17em] text-primary">{store.data.category}<span className="size-1 rounded-full bg-cyan-400"/>{store.data.location}</div><h1 className="text-4xl font-extrabold tracking-[-.06em] md:text-5xl">{store.data.name}</h1><p className="mt-4 max-w-xl text-sm leading-6 text-muted-foreground">{store.data.description}</p><div className="mt-5 flex gap-4 text-xs text-muted-foreground"><span className="flex items-center gap-1"><PackageCheck size={14}/>{store.data.productCount??0} products</span><span className="flex items-center gap-1"><BadgeCheck size={14}/>{store.data.status==='supported'?'TAPOUT ready':'Coming soon'}</span></div>{store.data.status==='supported'&&<div className="mt-5"><Show when="signed-in"><SelectStoreAction store={store.data}/></Show></div>}</div></div>
     <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><div className="text-[10px] font-bold uppercase tracking-[.18em] text-primary">The catalog</div><h2 className="mt-2 text-2xl font-extrabold tracking-tight">Shop {store.data.name}</h2></div><div className="flex flex-col gap-3 sm:flex-row"><label className="flex items-center gap-2 rounded-xl border border-border bg-card px-3"><Search size={15} className="text-muted-foreground"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find a product" className="h-10 w-full bg-transparent text-xs outline-none sm:w-56" data-testid="input-product-search"/></label><label className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs"><span className="text-muted-foreground">Sort</span><select value={sort} onChange={e=>setSort(e.target.value as typeof sort)} className="h-10 bg-transparent font-bold outline-none" data-testid="select-product-sort"><option value="featured">Featured</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option><option value="name">Name</option></select></label></div></div>
     {categories.length>0&&<div className="mb-5 flex flex-wrap gap-2"><button onClick={()=>setCategory('')} className={`rounded-full px-4 py-2 text-xs font-bold ${!category?'bg-primary text-white':'border border-border bg-card text-muted-foreground'}`} data-testid="button-product-category-all">All products</button>{categories.map(item=><button key={item} onClick={()=>setCategory(item)} className={`rounded-full px-4 py-2 text-xs font-bold ${category===item?'bg-primary text-white':'border border-border bg-card text-muted-foreground'}`} data-testid={`button-product-category-${item.toLowerCase().replaceAll(' ','-')}`}>{item}</button>)}</div>}
    {products.isLoading?<LoadingGrid/>:products.isError?<ErrorState retry={()=>void products.refetch()}/>:products.data?.length?<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{products.data.map(p=><ProductCard key={p.id} product={p}/>)}</div>:<EmptyState title="Nothing on the shelf yet" text="This shop’s catalog is being refreshed. Check back soon." action="Explore other shops"/>}
  </>}</PageFrame>;
}

function ProductPage() {
  const {productId=''}=useParams();const product=useGetProduct(productId,{query:{queryKey:getGetProductQueryKey(productId),enabled:!!productId}});
  return <PageFrame>{product.isLoading?<div className="grid gap-8 md:grid-cols-2"><div className="h-[430px] animate-pulse rounded-3xl bg-muted"/><div className="h-72 animate-pulse rounded-3xl bg-muted"/></div>:product.isError||!product.data?<ErrorState retry={()=>void product.refetch()}/>:<ProductDetail product={product.data}/>}</PageFrame>;
}
function ProductDetail({product}: {product:Product}) {
  return <><Link href={`/stores/${product.storeId}`} className="mb-7 inline-flex items-center gap-2 text-xs font-bold text-muted-foreground hover:text-primary" data-testid="link-product-store"><ArrowLeft size={14}/>Back to shop</Link><div className="grid gap-8 md:grid-cols-[1.08fr_.92fr]"><div className="product-image overflow-hidden rounded-[30px] border border-border"><img src={product.imageUrl} alt={product.name} className="h-full min-h-[320px] w-full object-cover md:min-h-[490px]" data-testid={`img-product-${product.id}`}/></div><div className="flex flex-col justify-center"><div className="text-[10px] font-bold uppercase tracking-[.18em] text-primary">{product.category}</div><h1 className="mt-3 text-4xl font-extrabold tracking-[-.06em] md:text-5xl" data-testid={`text-product-title-${product.id}`}>{product.name}</h1><p className="mt-3 text-sm text-muted-foreground">{product.unit}</p><div className="mt-7 text-3xl font-extrabold">{money(product.price)}</div><p className="mt-6 max-w-lg text-sm leading-7 text-muted-foreground">{product.description}</p><div className="mt-8 flex items-center gap-2 text-xs text-muted-foreground"><span className={`size-2 rounded-full ${product.inStock===false?'bg-amber-500':'bg-emerald-500'}`}/>{product.inStock===false?'Currently unavailable':'Available at this shop'}</div><div className="mt-7 flex gap-3"><AddButton product={product}/><span className="self-center text-xs text-muted-foreground">Add to your active shop basket</span></div>{product.specifications?.length? <div className="mt-9 border-t border-border pt-5"><h2 className="mb-3 text-xs font-bold uppercase tracking-[.14em]">Details</h2><ul className="space-y-2">{product.specifications.map((s,i)=><li key={i} className="flex gap-2 text-xs text-muted-foreground"><Check size={14} className="text-primary"/>{s}</li>)}</ul></div>:null}</div></div></>;
}

function AuthGate({children}: {children:ReactNode}) { return <><Show when="signed-in">{children}</Show><Show when="signed-out"><div className="mx-auto max-w-xl py-20 text-center"><div className="mx-auto mb-5 grid size-14 place-items-center rounded-2xl bg-secondary text-primary"><ShieldCheck/></div><h1 className="text-3xl font-extrabold tracking-tight">Your TAPOUT, all in one place.</h1><p className="mt-3 text-sm leading-6 text-muted-foreground">Sign in to see your saved shops, active basket, and purchase history.</p><Link href="/sign-in" className="mt-6 inline-flex rounded-full bg-primary px-6 py-3 text-sm font-bold text-white" data-testid="link-gate-sign-in">Sign in to continue</Link></div></Show></>; }

function CartPage() { return <PageFrame><AuthGate><CartContents/></AuthGate></PageFrame>; }
function ShoppingBagsPage() { return <PageFrame><AuthGate><CartContents bagMode/></AuthGate></PageFrame>; }
function CartContents({bagMode=false}: {bagMode?:boolean}) {
  const cart=useGetCart();const update=useUpdateCartItem();const remove=useRemoveCartItem();const clear=useClearCart();const checkout=useCheckout();const client=useQueryClient();const [,setLocation]=useLocation();
  const refresh=()=>Promise.all([client.invalidateQueries({queryKey:getGetCartQueryKey()}),client.invalidateQueries({queryKey:getGetShoppingSummaryQueryKey()})]);
  const mutate=(fn:()=>Promise<unknown>)=>void fn().then(()=>refresh());
  const onCheckout=()=>checkout.mutate(undefined,{onSuccess:order=>{void refresh();void client.invalidateQueries({queryKey:getListOrdersQueryKey()});setLocation(`/purchases/${order.id}`);}});
  if(cart.isLoading) return <><PageTitle eyebrow={bagMode?"Shopping bags":"Your basket"} title={bagMode?"Loading your active bag":"Loading your basket"}/><div className="h-64 animate-pulse rounded-3xl bg-muted"/></>;
  if(cart.isError) return <><PageTitle eyebrow={bagMode?"Shopping bags":"Your basket"} title={bagMode?"Your active bag":"Your basket"}/><ErrorState retry={()=>void cart.refetch()}/></>;
  if(!cart.data?.items?.length) {
    if(bagMode&&cart.data?.storeId) return <><PageTitle eyebrow="Shopping bags" title="Your active store session." body="This bag is reserved for one store. Add products from its catalog to continue."/><div className="flex flex-col gap-5 rounded-[26px] border border-border bg-card p-6 sm:flex-row sm:items-center"><div className="grid size-14 place-items-center rounded-2xl bg-secondary text-primary"><ShoppingBag size={23}/></div><div className="flex-1"><div className="text-[10px] font-bold uppercase tracking-[.16em] text-primary">Selected store</div><h2 className="mt-1 text-lg font-extrabold">{cart.data.storeName}</h2><p className="mt-1 text-sm text-muted-foreground">Your store-specific bag is empty.</p></div><Link href={`/stores/${cart.data.storeId}`} className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white" data-testid="link-resume-shopping-session">Resume shopping<ArrowRight size={15}/></Link></div></>;
    return <><PageTitle eyebrow={bagMode?"Shopping bags":"Your basket"} title={bagMode?"No active shopping bag yet.":"Nothing in your basket yet."}/><EmptyState title={bagMode?"Choose a store to start a bag":"A good shop is a good start"} text="Choose a participating shop and add products to its store-specific bag." action="Discover shops"/></>;
  }
  const c=cart.data;
  return <><PageTitle eyebrow={bagMode?"Shopping bags":"Your basket"} title={bagMode?"Your active store bag.":"Ready when you are."} body="Each bag stays with one store. Checkout submits an order with payment still pending."/><div className="grid gap-7 lg:grid-cols-[1fr_340px]"><section className="overflow-hidden rounded-[26px] border border-border bg-card"><div className="flex items-center justify-between border-b border-border px-5 py-4"><div><div className="text-[10px] font-bold uppercase tracking-[.15em] text-primary">Active store bag</div><div className="mt-1 font-extrabold">{c.storeName}</div></div><button onClick={()=>window.confirm('Remove every item from this bag?')&&clear.mutate(undefined,{onSuccess:()=>void refresh()})} className="text-xs font-bold text-muted-foreground hover:text-red-500" data-testid="button-clear-cart">Clear bag</button></div>{c.items.map(({product,quantity,lineTotal})=><div key={product.id} className="flex items-center gap-4 border-b border-border px-4 py-4 last:border-0 sm:px-5" data-testid={`row-cart-item-${product.id}`}><div className="product-image size-[68px] shrink-0 overflow-hidden rounded-2xl"><img src={product.imageUrl} alt={product.name} className="h-full w-full object-cover"/></div><div className="min-w-0 flex-1"><div className="truncate text-sm font-bold">{product.name}</div><div className="mt-1 text-xs text-muted-foreground">{money(product.price)} / {product.unit}</div><div className="mt-3 flex items-center gap-2"><button onClick={()=>mutate(()=>update.mutateAsync({productId:product.id,data:{quantity:Math.max(0,quantity-1)}}))} className="grid size-7 place-items-center rounded-full border border-border" aria-label="Decrease quantity" data-testid={`button-decrease-${product.id}`}><Minus size={13}/></button><span className="w-5 text-center text-xs font-bold">{quantity}</span><button onClick={()=>mutate(()=>update.mutateAsync({productId:product.id,data:{quantity:quantity+1}}))} className="grid size-7 place-items-center rounded-full border border-border" aria-label="Increase quantity" data-testid={`button-increase-${product.id}`}><Plus size={13}/></button><button onClick={()=>mutate(()=>remove.mutateAsync({productId:product.id}))} className="ml-2 text-[10px] font-bold text-muted-foreground hover:text-red-500" data-testid={`button-remove-${product.id}`}>Remove</button></div></div><div className="font-bold">{money(lineTotal)}</div></div>)}</section><aside className="h-fit rounded-[26px] border border-border bg-card p-5"><div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">Items</span><span className="font-bold">{c.itemCount}</span></div><div className="mt-3 flex items-center justify-between text-sm"><span className="text-muted-foreground">Subtotal</span><span className="font-bold">{money(c.subtotal)}</span></div><div className="my-5 border-t border-border"/><div className="flex items-end justify-between"><span className="text-sm font-bold">Order total</span><span className="text-2xl font-extrabold">{money(c.subtotal)}</span></div><p className="mt-4 rounded-xl bg-secondary/60 p-3 text-[11px] leading-5 text-secondary-foreground">Payment is pending. This checkout submits your order; it does not process a payment.</p><button onClick={onCheckout} disabled={checkout.isPending} className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-3.5 text-sm font-bold text-white transition hover:bg-blue-700 disabled:opacity-50" data-testid="button-checkout">{checkout.isPending?'Submitting order':'Continue to checkout'}<ArrowRight size={15}/></button>{checkout.isError&&<p className="mt-3 text-xs text-red-500" data-testid="status-checkout-error">We couldn’t submit the order. Please try again.</p>}<div className="mt-4 flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground"><ShieldCheck size={13}/>Secure order details</div></aside></div></>;
}

function FavoritesPage() {return <PageFrame><AuthGate><FavoritesContents/></AuthGate></PageFrame>}
function FavoritesContents() {
  const fav=useListFavorites();
  return <><PageTitle eyebrow="Saved for later" title="Your shortlist." body="Shops and products you’ve kept close."/>
    {fav.isLoading?<LoadingGrid/>:fav.isError?<ErrorState retry={()=>void fav.refetch()}/>:!fav.data?.stores.length&&!fav.data?.products.length?<EmptyState title="Keep the good ones close" text="Save a shop or product and it’ll be waiting here." action="Find a shop"/>:<div className="space-y-10">{fav.data.stores.length>0&&<section><h2 className="mb-4 text-lg font-extrabold">Saved shops</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{fav.data.stores.map(s=><StoreCard key={s.id} store={s}/>)}</div></section>}{fav.data.products.length>0&&<section><h2 className="mb-4 text-lg font-extrabold">Saved products</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{fav.data.products.map(p=><ProductCard key={p.id} product={p}/>)}</div></section>}</div>}
  </>;
}
function PurchasesPage() {return <PageFrame><AuthGate><PurchasesContents/></AuthGate></PageFrame>}
function PurchasesContents() {
  const orders=useListOrders();
  return <><PageTitle eyebrow="Your orders" title="Every trip, accounted for." body="Order history and digital invoices are always within reach."/>
    {orders.isLoading?<div className="space-y-3">{[1,2,3].map(i=><div key={i} className="h-24 animate-pulse rounded-2xl bg-muted"/>)}</div>:orders.isError?<ErrorState retry={()=>void orders.refetch()}/>:!orders.data?.length?<EmptyState title="Your first order is still ahead" text="When you check out at a participating shop, your order and digital invoice will show up here." action="Browse shops"/>:<div className="space-y-3">{orders.data.map(o=><Link href={`/purchases/${o.id}`} key={o.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 transition hover:border-primary/40" data-testid={`card-order-${o.id}`}><div className="flex items-center gap-4"><div className="grid size-12 place-items-center rounded-2xl bg-secondary text-primary"><ReceiptText size={20}/></div><div><div className="font-bold">{o.store.name}</div><div className="mt-1 text-xs text-muted-foreground">Order {o.orderNumber} · {new Date(o.createdAt).toLocaleDateString()}</div></div></div><div className="flex items-center gap-4"><span className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${o.paymentStatus==='paid'?'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200':'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'}`} data-testid={`status-payment-${o.id}`}>{o.paymentStatus==='paid'?'Paid':'Payment pending'}</span><span className="font-extrabold">{money(o.total)}</span><ArrowRight size={16} className="text-muted-foreground"/></div></Link>)}</div>}
  </>;
}
function PurchaseDetailPage() {
  const {orderId=''}=useParams();
  const order=useGetOrder(orderId,{query:{queryKey:getGetOrderQueryKey(orderId),enabled:!!orderId}});
  return <PageFrame><AuthGate>{order.isLoading?<div className="h-72 animate-pulse rounded-3xl bg-muted"/>:order.isError||!order.data?<ErrorState retry={()=>void order.refetch()}/>:<>
    <Link href="/purchases" className="mb-7 inline-flex items-center gap-2 text-xs font-bold text-muted-foreground" data-testid="link-orders-back"><ArrowLeft size={14}/>Purchase history</Link>
    <PageTitle eyebrow="Digital invoice" title={`Order ${order.data.orderNumber}`} body={`${order.data.store.name} · ${new Date(order.data.createdAt).toLocaleString()}`}/>
    <div className="max-w-3xl rounded-[26px] border border-border bg-card p-5 md:p-7">
      {order.data.items.map((item,i)=><div key={i} className="flex items-center justify-between border-b border-border py-4 first:pt-0"><div className="flex items-center gap-3"><img src={item.imageUrl} alt="" className="size-14 rounded-xl object-cover"/><div><div className="text-sm font-bold">{item.name}</div><div className="mt-1 text-xs text-muted-foreground">{item.quantity} × {money(item.price)} / {item.unit}</div></div></div><span className="font-bold">{money(item.lineTotal)}</span></div>)}
      <div className="mt-5 flex justify-between text-sm"><span className="text-muted-foreground">Subtotal</span><span>{money(order.data.subtotal)}</span></div>
      <div className="mt-3 flex justify-between text-lg font-extrabold"><span>Total</span><span>{money(order.data.total)}</span></div>
      <div className="mt-5 flex items-center gap-2 rounded-xl bg-secondary/70 p-3 text-xs font-semibold text-secondary-foreground"><Clock3 size={15}/>Payment status: {order.data.paymentStatus==='paid'?'Paid':'Pending payment'}</div>
      <Link href={`/verification/${order.data.id}`} className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white" data-testid="link-exit-verification"><ShieldCheck size={15}/>Check exit status<ArrowRight size={15}/></Link>
    </div>
  </>}</AuthGate></PageFrame>;
}

function ExitVerificationPage() {
  const {orderId=''}=useParams();
  const order=useGetOrder(orderId,{query:{queryKey:getGetOrderQueryKey(orderId),enabled:!!orderId}});
  const isReady=order.data?.paymentStatus==='paid'&&order.data?.status==='completed';
  return <PageFrame><AuthGate>
    {order.isLoading?<div className="h-72 animate-pulse rounded-3xl bg-muted"/>:order.isError||!order.data?<ErrorState retry={()=>void order.refetch()}/>:<>
      <PageTitle eyebrow="Smart exit verification" title={isReady?"Order status is complete.":"Order is not ready for exit."} body={`Order ${order.data.orderNumber} · ${order.data.store.name}`}/>
      <div className="max-w-2xl rounded-[26px] border border-border bg-card p-6">
        <div className={`flex items-start gap-4 rounded-2xl p-5 ${isReady?'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100':'bg-amber-50 text-amber-950 dark:bg-amber-950/50 dark:text-amber-100'}`}>
          {isReady?<CheckCircle2 className="mt-0.5 shrink-0" size={22}/>:<Clock3 className="mt-0.5 shrink-0" size={22}/>}
          <div><h2 className="font-extrabold">{isReady?"Payment and order are complete":"Payment or order completion is still pending"}</h2><p className="mt-1 text-sm leading-6">{isReady?"The order record is complete.":"Complete payment and wait for the order to be marked complete before relying on this status."}</p></div>
        </div>
        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-xs font-semibold text-muted-foreground">Payment status</dt><dd className="mt-1 font-bold">{order.data.paymentStatus==='paid'?'Paid':'Pending payment'}</dd></div>
          <div><dt className="text-xs font-semibold text-muted-foreground">Order status</dt><dd className="mt-1 font-bold capitalize">{order.data.status}</dd></div>
        </dl>
        <p className="mt-5 rounded-xl border border-border bg-secondary/40 p-4 text-xs leading-5 text-muted-foreground" data-testid="notice-exit-verification-limit">
          This is a demo status check based on the TAPOUT order record. No store POS, payment gateway, exit sensor, or physical security verification is connected.
        </p>
        <Link href={`/purchases/${order.data.id}`} className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-primary" data-testid="link-verification-receipt"><ReceiptText size={16}/>Return to digital receipt<ArrowRight size={15}/></Link>
      </div>
    </>}
  </AuthGate></PageFrame>;
}

function ProfilePage() { return <PageFrame><AuthGate><ProfileContents/></AuthGate></PageFrame>; }
function ProfileContents() {
  const {user,isLoaded}=useUser();const {signOut}=useClerk();
  const summary=useGetShoppingSummary();
  const cart=useGetCart();
  const orders=useListOrders();
  if(!isLoaded)return <div className="h-64 animate-pulse rounded-3xl bg-muted"/>;
  const recentOrder=orders.data?.[0];
  return <><PageTitle eyebrow="My account" title="Your TAPOUT profile." body="Personal information, account settings, and a summary of your shopping activity."/>
    <div className="grid gap-6 lg:grid-cols-[1.1fr_.9fr]">
      <section className="rounded-[26px] border border-border bg-card p-6">
        <div className="flex items-center gap-4 border-b border-border pb-6">
          <div className="grid size-16 place-items-center rounded-full bg-primary text-xl font-extrabold text-white">{user?.firstName?.[0]??'T'}{user?.lastName?.[0]??''}</div>
          <div><h2 className="font-extrabold">{user?.fullName??'TAPOUT shopper'}</h2><p className="mt-1 text-sm text-muted-foreground">{user?.primaryEmailAddress?.emailAddress}</p></div>
        </div>
        <h3 className="mt-5 text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Personal information</h3>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-secondary/50 p-3"><dt className="text-[10px] font-semibold text-muted-foreground">First name</dt><dd className="mt-1 text-sm font-bold">{user?.firstName||'Not provided'}</dd></div>
          <div className="rounded-xl bg-secondary/50 p-3"><dt className="text-[10px] font-semibold text-muted-foreground">Last name</dt><dd className="mt-1 text-sm font-bold">{user?.lastName||'Not provided'}</dd></div>
          <div className="rounded-xl bg-secondary/50 p-3 sm:col-span-2"><dt className="text-[10px] font-semibold text-muted-foreground">Email address</dt><dd className="mt-1 break-all text-sm font-bold">{user?.primaryEmailAddress?.emailAddress||'Not provided'}</dd></div>
        </dl>
      </section>
      <section className="rounded-[26px] border border-border bg-card p-6">
        <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-primary"><Activity size={14}/>Shopping activity</div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-secondary/50 p-3"><div className="text-xl font-extrabold">{orders.data?.length??0}</div><div className="mt-1 text-[10px] text-muted-foreground">Orders</div></div>
          <div className="rounded-xl bg-secondary/50 p-3"><div className="text-xl font-extrabold">{summary.data?.favoriteCount??0}</div><div className="mt-1 text-[10px] text-muted-foreground">Saved</div></div>
          <div className="rounded-xl bg-secondary/50 p-3"><div className="text-xl font-extrabold">{cart.data?.itemCount??0}</div><div className="mt-1 text-[10px] text-muted-foreground">Bag items</div></div>
        </div>
        {recentOrder&&<Link href={`/purchases/${recentOrder.id}`} className="mt-4 flex items-center gap-3 rounded-xl border border-border p-3 hover:border-primary/40" data-testid="link-profile-recent-order"><ReceiptText className="shrink-0 text-primary" size={17}/><span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">Latest: {recentOrder.store.name}</span><span className="mt-1 block text-[10px] text-muted-foreground">Order {recentOrder.orderNumber} · {new Date(recentOrder.createdAt).toLocaleDateString()}</span></span><ArrowRight size={14}/></Link>}
      </section>
    </div>
    <section className="mt-6 rounded-[26px] border border-border bg-card p-6">
      <h3 className="text-lg font-extrabold">Account settings</h3>
      <p className="mt-1 text-sm text-muted-foreground">Choose your appearance and manage your TAPOUT account.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="flex items-center justify-between rounded-2xl border border-border p-4"><div><div className="text-sm font-bold">Appearance</div><div className="mt-1 text-xs text-muted-foreground">Switch between light and dark mode</div></div><ThemeToggle/></div>
        <button onClick={()=>void signOut({redirectUrl:basePath||'/'})} className="flex items-center gap-3 rounded-2xl border border-border p-4 text-left hover:border-primary/50" data-testid="button-sign-out"><LogOut className="text-primary" size={18}/><span className="text-sm font-bold">Sign out</span><ArrowRight className="ml-auto text-muted-foreground" size={15}/></button>
      </div>
    </section>
    <div className="mt-6 grid gap-3 sm:grid-cols-3">
      <Link href="/purchases" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 hover:border-primary/50" data-testid="link-profile-purchases"><ReceiptText className="text-primary" size={18}/><span className="text-sm font-bold">Purchase history</span><ArrowRight className="ml-auto text-muted-foreground" size={15}/></Link>
      <Link href="/favorites" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 hover:border-primary/50" data-testid="link-profile-favorites"><Heart className="text-primary" size={18}/><span className="text-sm font-bold">Saved items</span><ArrowRight className="ml-auto text-muted-foreground" size={15}/></Link>
      <Link href="/bags" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 hover:border-primary/50" data-testid="link-profile-bags"><ShoppingBag className="text-primary" size={18}/><span className="text-sm font-bold">Shopping bags</span><ArrowRight className="ml-auto text-muted-foreground" size={15}/></Link>
    </div>
  </>;
}

function SignInPage() {return <AuthPage><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`}/></AuthPage>}
function SignUpPage() {return <AuthPage><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`}/></AuthPage>}
function AuthPage({children}: {children:ReactNode}) {return <div className="grid min-h-[100dvh] bg-background lg:grid-cols-[1fr_1fr]"><div className="relative hidden overflow-hidden bg-[#102b4a] p-12 text-white lg:flex lg:flex-col lg:justify-between"><div className="absolute -right-36 -top-24 size-[560px] rounded-full border border-cyan-300/20"/><div className="absolute right-16 top-28 size-[360px] rounded-full border border-blue-300/15"/><Brand/><div className="relative max-w-lg"><div className="mb-4 text-[10px] font-bold uppercase tracking-[.2em] text-cyan-300">Shop. Pay. Go.</div><h1 className="text-6xl font-extrabold leading-[1.02] tracking-[-.07em]">The checkout<br/>line is optional.</h1><p className="mt-6 max-w-sm text-sm leading-6 text-blue-100/70">Find participating shops, build your basket, and keep every order in one place.</p></div><div className="font-mono text-[10px] tracking-[.16em] text-blue-100/50">TAPOUT / SHOPPING, UNCOMPLICATED</div></div><div className="flex min-h-[100dvh] items-center justify-center px-4 py-10"><div className="w-full max-w-[460px]"><div className="mb-8 flex items-center justify-between lg:hidden"><Brand/><ThemeToggle/></div><div className="mb-8 hidden lg:block"><div className="text-[10px] font-bold uppercase tracking-[.18em] text-primary">Welcome to TAPOUT</div><h2 className="mt-2 text-2xl font-extrabold tracking-tight">A faster way to shop.</h2></div>{children}<div className="mt-7 text-center text-xs text-muted-foreground">By continuing, you agree to shop with clarity.</div></div></div></div>}

function ClerkQueryCacheInvalidator() {
  const { addListener } = useClerk();
  const client = useQueryClient();
  const previousUser = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const currentUser = user?.id ?? null;
      if (previousUser.current !== undefined && previousUser.current !== currentUser) client.clear();
      previousUser.current = currentUser;
    });
    return unsubscribe;
  }, [addListener, client]);
  return null;
}

function LandingRoute(){return <><Show when="signed-in"><Redirect to="/stores"/></Show><Show when="signed-out"><HomePage/></Show></>}
function ClerkRoutes() {
  const [,setLocation]=useLocation();
  return <ClerkProvider publishableKey={clerkPubKey} proxyUrl={clerkProxyUrl} appearance={{theme:shadcn,cssLayerName:'clerk',options:{logoPlacement:'inside',logoLinkUrl:basePath||'/',logoImageUrl:`${window.location.origin}${basePath}/logo.svg`},variables:{colorPrimary:'#2563EB',colorForeground:'#102b4a',colorMutedForeground:'#63758a',colorDanger:'#dc2626',colorBackground:'#ffffff',colorInput:'#f5f8fc',colorInputForeground:'#102b4a',colorNeutral:'#102b4a',fontFamily:'Manrope, sans-serif',borderRadius:'1rem'},elements:{rootBox:'w-full flex justify-center',cardBox:'bg-white rounded-3xl w-[440px] max-w-full overflow-hidden shadow-xl',card:'!shadow-none !border-0 !bg-transparent !rounded-none',footer:'!shadow-none !border-0 !bg-transparent !rounded-none',headerTitle:'text-[#102b4a] font-extrabold tracking-tight',headerSubtitle:'text-[#63758a]',socialButtonsBlockButtonText:'text-[#102b4a] font-semibold',formFieldLabel:'text-[#102b4a] font-semibold',footerActionLink:'text-[#2563EB] font-bold',footerActionText:'text-[#63758a]',dividerText:'text-[#63758a]',identityPreviewEditButton:'text-[#2563EB]',formFieldSuccessText:'text-emerald-700',alertText:'text-red-700',logoBox:'mb-2',logoImage:'rounded-xl',socialButtonsBlockButton:'border-[#dbe4ee] hover:bg-[#f2f7fd]',formButtonPrimary:'bg-[#2563EB] hover:bg-[#1d4ed8] font-bold',formFieldInput:'bg-[#f5f8fc] border-[#dbe4ee] text-[#102b4a]',footerAction:'bg-transparent',dividerLine:'bg-[#dbe4ee]',alert:'bg-red-50 border-red-200',otpCodeFieldInput:'border-[#dbe4ee] text-[#102b4a]',formFieldRow:'mb-4',main:'gap-5'}}} signInUrl={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} localization={{signIn:{start:{title:'Welcome back',subtitle:'Sign in to get back to your shops'}},signUp:{start:{title:'Make room for better shopping',subtitle:'Create your TAPOUT account'}}}} routerPush={to=>setLocation(stripBase(to))} routerReplace={to=>setLocation(stripBase(to),{replace:true})}>
    <QueryClientProvider client={queryClient}><ClerkQueryCacheInvalidator/><Switch>
      <Route path="/" component={LandingRoute}/><Route path="/stores" component={StoresPage}/><Route path="/stores/:storeId" component={StorePage}/><Route path="/products/:productId" component={ProductPage}/>
      <Route path="/scan" component={QRScannerPage}/><Route path="/bags" component={ShoppingBagsPage}/><Route path="/cart" component={CartPage}/>
      <Route path="/verification/:orderId" component={ExitVerificationPage}/><Route path="/purchases/:orderId" component={PurchaseDetailPage}/><Route path="/purchases" component={PurchasesPage}/><Route path="/favorites" component={FavoritesPage}/><Route path="/profile" component={ProfilePage}/>
      <Route path="/sign-in/*?" component={SignInPage}/><Route path="/sign-up/*?" component={SignUpPage}/><Route component={NotFound}/>
    </Switch></QueryClientProvider>
  </ClerkProvider>;
}
function App() { if(!clerkPubKey) throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in .env file'); return <WouterRouter base={basePath}><ClerkRoutes/></WouterRouter>; }
export default App;
