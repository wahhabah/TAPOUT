import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type MouseEvent as ReactMouseEvent } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft, ArrowRight, ArrowUpRight, BadgeCheck, Check, Clock3, Download, Heart, Loader2, MapPin, Menu, Minus, Moon,
  PackageCheck, Plus, Search, ShieldCheck, ShoppingBag, ShoppingCart, Sparkles, Sun, X,
  LogOut, ReceiptText, UserRound, QrCode, Activity, CheckCircle2,
} from 'lucide-react';
import { Link, Route, Router as WouterRouter, Switch, useLocation, useParams } from 'wouter';
import {
  useAddCartItem, useCheckout, useCheckoutGuest, useClearCart, useCreateCheckoutSession,
  useCreateGuestCheckoutSession, useCreateExitVerification, useGetCart, useGetGuestOrder,
  useGetOrder, useGetProduct, useGetLatestExitVerification, useGetShoppingSummary,
  useGetStore, useListFavorites, useListOrders, useListProducts, useListShoppingSessions,
  useListStores, useRemoveCartItem, useSelectCartStore, useToggleFavorite,
  useUpdateCartItem, getGetCartQueryKey, getGetShoppingSummaryQueryKey, getListFavoritesQueryKey,
  getListOrdersQueryKey, getGetOrderQueryKey, getGetLatestExitVerificationQueryKey, getGetStoreQueryKey, getGetProductQueryKey,
} from '@workspace/api-client-react';
import type { Cart, Favorites, Product, ProductColorOption, ShoppingSummary, Store } from '@workspace/api-client-react';
import { LanguageProvider, useLanguage } from '@/lib/i18n';
import { GuestStoreProvider, useGuestStore } from '@/lib/guest-store';
import { hasSavedVariantDetails, isWearableProductCategory, isWearableStoreCategory } from '@/lib/catalog-display';
import { loadPaymentLink, savePaymentLink } from '@/lib/payment-links';
import { Show, SignIn, SignUp, SupabaseAuthProvider, useSupabaseAuth, useUser } from '@/lib/supabase-auth';
import { BusinessAdminPage, BusinessDashboardPage } from '@/components/business-dashboard';
import { ChatbotWidget } from '@/components/chatbot-widget';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import NotFound from '@/pages/not-found';
import './index.css';

const queryClient = new QueryClient();
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const stripBase = (path: string) => basePath && path.startsWith(basePath) ? path.slice(basePath.length) || '/' : path;
const QrCamera = lazy(() => import('@/components/qr-camera'));

function cartWithItems(cart: Cart, items: Cart["items"]): Cart {
  const subtotal = Math.round(items.reduce((sum, item) => sum + item.lineTotal, 0) * 100) / 100;
  return { ...cart, items, subtotal, itemCount: items.reduce((sum, item) => sum + item.quantity, 0) };
}

function addCartItemOptimistically(cart: Cart | undefined, product: Product, size: string, color: string, storeName?: string): Cart {
  const sameStore = cart?.storeId === product.storeId;
  const items = sameStore ? [...cart.items] : [];
  const existingIndex = items.findIndex((item) => item.product.id === product.id && item.size === size && item.color === color);
  if (existingIndex >= 0) {
    const existing = items[existingIndex];
    const quantity = existing.quantity + 1;
    items[existingIndex] = { ...existing, quantity, lineTotal: Math.round(product.price * quantity * 100) / 100 };
  } else {
    items.push({ product, size, color, quantity: 1, lineTotal: Math.round(product.price * 100) / 100 });
  }
  const nextCart: Cart = {
    storeId: product.storeId,
    storeName: sameStore ? cart?.storeName ?? storeName ?? null : storeName ?? null,
    sessionId: sameStore ? cart?.sessionId ?? null : null,
    sessionNumber: sameStore ? cart?.sessionNumber ?? null : null,
    items: [],
    subtotal: 0,
    itemCount: 0,
  };
  return cartWithItems(nextCart, items);
}

function writeCartCache(client: QueryClient, cart: Cart) {
  client.setQueryData<Cart>(getGetCartQueryKey(), cart);
  client.setQueryData<ShoppingSummary>(getGetShoppingSummaryQueryKey(), (current) =>
    current ? { ...current, cartCount: cart.itemCount, activeStoreId: cart.storeId } : current,
  );
}

function withStoreFavorite(current: Favorites | undefined, store: Store, saved: boolean): Favorites {
  const favorites = current ?? { stores: [], products: [] };
  return {
    ...favorites,
    stores: saved
      ? [store, ...favorites.stores.filter((item) => item.id !== store.id)]
      : favorites.stores.filter((item) => item.id !== store.id),
  };
}

function withProductFavorite(current: Favorites | undefined, product: Product, saved: boolean): Favorites {
  const favorites = current ?? { stores: [], products: [] };
  return {
    ...favorites,
    products: saved
      ? [product, ...favorites.products.filter((item) => item.id !== product.id)]
      : favorites.products.filter((item) => item.id !== product.id),
  };
}

function ThemeToggle() {
  const {t,dark,setDark}=useLanguage();
  return <button className="grid size-9 place-items-center rounded-full text-foreground/80 transition hover:bg-muted hover:text-primary" onClick={() => setDark(!dark)} aria-label={t("Toggle theme")} data-testid="button-theme-toggle">{dark ? <Sun size={17}/> : <Moon size={17}/>}</button>;
}

function LanguageToggle() {
  const {language,setLanguage,t}=useLanguage();
  const nextLanguage=language==='en'?'ar':'en';
  return <button
    type="button"
    onClick={()=>setLanguage(nextLanguage)}
    className="px-2 py-1 text-[13px] font-semibold text-foreground/80 transition hover:text-primary"
    aria-label={t(nextLanguage==='ar'?'Switch language to Arabic':'Switch language to English')}
    data-testid="button-language-toggle"
  >
    {nextLanguage==='ar'?'العربية':'EN'}
  </button>;
}

function Brand({ inverse = false }: { inverse?: boolean }) {
  const {t}=useLanguage();
  return <Link href="/" className="flex flex-col leading-none" data-testid="link-tapout-home"><span className={`text-[18px] font-extrabold tracking-[.16em] ${inverse?'text-white':'text-foreground'}`}>TAPOUT</span><span className={`mt-1 text-[9px] font-medium tracking-[.03em] ${inverse?'text-blue-100/70':'text-muted-foreground'}`}>{t('Shop. Pay. Go.')}</span></Link>;
}

function ProtectedCartBadge() {
  const summary = useGetShoppingSummary();
  const count = summary.data?.cartCount ?? 0;
  if (count === 0) return null;
  return <span className="absolute -right-1 -top-1 grid min-w-[16px] h-[16px] place-items-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground" data-testid="text-cart-count">{count}</span>;
}

function GuestCartBadge() {
  const { cart } = useGuestStore();
  if (cart.itemCount === 0) return null;
  return <span className="absolute -right-1 -top-1 grid min-w-[16px] h-[16px] place-items-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground" data-testid="text-guest-cart-count">{cart.itemCount}</span>;
}

function Header() {
  const {t}=useLanguage();
  const {user}=useUser();
  const accountEmail=user?.primaryEmailAddress?.emailAddress??"";
  const accountLabel=user?.fullName||accountEmail||t("Profile");
  const [menuOpen, setMenuOpen] = useState(false);
  const [location] = useLocation();
  useEffect(()=>setMenuOpen(false),[location]);
  const primaryNav = [
    ['Home', '/'], ['Stores', '/stores'], ['Scan', '/scan'], ['Bags', '/bags'], ['Purchases', '/purchases'], ['Business', '/business'],
  ];
  const allNavItems = [
    ['Home', '/'], ['Stores', '/stores'], ['Scan', '/scan'], ['Bags', '/bags'],
    ['Cart', '/cart'], ['Purchases', '/purchases'], ['Saved', '/favorites'],
    ['Profile', '/profile'], ['Business', '/business'], ['Business admin', '/business/admin'],
  ];
  const currentPath=location.split(/[?#]/,1)[0].replace(/\/+$/,'')||'/';
  const isActive = (path:string) => {
    const targetPath=path.split(/[?#]/,1)[0].replace(/\/+$/,'')||'/';
    if(currentPath===targetPath) return true;
    if(targetPath==='/stores') return currentPath.startsWith('/stores/')||currentPath.startsWith('/products/');
    if(targetPath==='/purchases') return currentPath.startsWith('/purchases/');
    return false;
  };
  const linkClass = (path:string) => `nav-link text-[13px] font-medium ${isActive(path)?'font-semibold text-primary':'text-muted-foreground hover:text-foreground'}`;
  return <>
    <div className="bg-[#102b4a] px-4 py-2 text-center text-[11px] font-medium tracking-[.02em] text-blue-100/90 dark:bg-[#0b1f36]">
      {t("Local shopping across Kuwait — skip the line")}
    </div>
    <header className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-xl">
      <div className="shell flex h-[72px] items-center justify-between gap-4">
        <Brand/>
        <nav className="hidden items-center gap-7 lg:flex" aria-label={t('Main navigation')}>
          {primaryNav.map(([name,path])=><Link key={path} href={path} aria-current={isActive(path)?'page':undefined} className={linkClass(path)} data-testid={`link-nav-${name.toLowerCase().replaceAll(' ','-')}`}>{t(name)}</Link>)}
          <Show when="signed-out"><Link href="/sign-in" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition hover:text-foreground" data-testid="link-sign-in"><UserRound size={15}/>{t('Sign in')}</Link></Show>
          <Show when="signed-in"><Link href="/profile" aria-current={isActive('/profile')?'page':undefined} title={accountEmail||accountLabel} className={`inline-flex max-w-[180px] items-center gap-1.5 ${linkClass('/profile')}`} data-testid="link-profile-header"><UserRound size={15}/><span className="truncate">{accountLabel}</span></Link></Show>
        </nav>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <LanguageToggle/>
          <ThemeToggle/>
          <Link href="/favorites" className={`grid size-9 place-items-center rounded-full transition hover:bg-muted ${isActive('/favorites')?'text-primary':'text-foreground/80 hover:text-primary'}`} aria-label={t('Open favorites')} data-testid="link-favorites-header"><Heart size={17}/></Link>
          <Link href="/cart" className={`relative grid size-9 place-items-center rounded-full transition hover:bg-muted ${isActive('/cart')?'text-primary':'text-foreground/80 hover:text-primary'}`} aria-label={t('Open cart')} data-testid="link-cart-header"><ShoppingBag size={17}/><Show when="signed-in"><ProtectedCartBadge/></Show><Show when="signed-out"><GuestCartBadge/></Show></Link>
          <button onClick={()=>setMenuOpen(!menuOpen)} aria-expanded={menuOpen} className="grid size-9 place-items-center rounded-full border border-border lg:hidden" aria-label={t(menuOpen?"Close navigation":"Open navigation")} data-testid="button-mobile-menu">{menuOpen?<X size={17}/>:<Menu size={17}/>}</button>
        </div>
      </div>
      {menuOpen&&<nav className="shell grid grid-cols-2 gap-2 border-t border-border py-3 lg:hidden" aria-label={t('Main navigation')}>
        <Show when="signed-in"><Link href="/profile" onClick={()=>setMenuOpen(false)} className="col-span-2 flex min-w-0 items-center gap-3 rounded-lg border border-primary/15 bg-secondary/50 px-3 py-3" data-testid="link-mobile-account-identity"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><UserRound size={17}/></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-foreground">{accountLabel}</span>{accountEmail&&accountEmail!==accountLabel&&<span className="block truncate text-xs text-muted-foreground">{accountEmail}</span>}</span></Link></Show>
        {allNavItems.map(([name,path])=><Link key={path} href={path} aria-current={isActive(path)?'page':undefined} onClick={()=>setMenuOpen(false)} className={`rounded-lg border px-3 py-3 text-sm font-semibold transition ${isActive(path)?'border-primary/30 bg-primary/[.07] text-primary':'border-border bg-card text-foreground hover:border-primary/30'}`} data-testid={`link-mobile-${name.toLowerCase().replaceAll(' ','-')}`}>{t(name)}</Link>)}
        <Show when="signed-out"><Link href="/sign-in" onClick={()=>setMenuOpen(false)} className="rounded-lg border border-border px-3 py-3 text-sm font-semibold text-foreground" data-testid="link-mobile-sign-in">{t('Sign in')}</Link><Link href="/sign-up" onClick={()=>setMenuOpen(false)} className="rounded-lg bg-primary px-3 py-3 text-sm font-semibold text-primary-foreground" data-testid="link-mobile-sign-up">{t('Create account')}</Link></Show>
      </nav>}
    </header>
    <div className="mobile-bottom-dock border-t border-border bg-background/95 px-4 pb-[env(safe-area-inset-bottom)] pt-2 backdrop-blur-lg">
       <nav className="mx-auto flex max-w-xl items-center justify-around" aria-label={t('Quick navigation')}>{[['Home','/','home'],['Stores','/stores','shops'],['Scan','/scan','scan'],['Cart','/cart','cart'],['Profile','/profile','profile']].map(([n,p,icon])=><Link key={p} href={p} aria-current={isActive(p)?'page':undefined} className={`mobile-dock-link flex min-w-14 flex-col items-center gap-1 py-1 text-[10px] font-bold ${isActive(p)?'text-primary':'text-muted-foreground'}`} data-testid={`link-bottom-${n.toLowerCase()}`}><span className="relative">{icon==='cart'?<><ShoppingCart size={19}/><Show when="signed-in"><ProtectedCartBadge/></Show><Show when="signed-out"><GuestCartBadge/></Show></>:icon==='home'?<Sparkles size={19}/>:icon==='profile'?<UserRound size={19}/>:icon==='scan'?<QrCode size={19}/>:<ShoppingBag size={19}/>}</span>{t(n)}</Link>)}</nav>
    </div>
  </>;
}

function PageFrame({ children }: {children: ReactNode}) { return <><Header/><main className="shell mobile-safe-bottom min-h-[calc(100dvh-73px)] pb-20 pt-10 md:pt-14">{children}</main><Footer/></>; }
function Footer() { const {t}=useLanguage(); return <footer className="border-t border-border py-8"><div className="shell flex flex-col justify-between gap-4 text-xs text-muted-foreground sm:flex-row sm:items-center"><div className="flex items-center gap-2"><span className="tapout-mark scale-[.72]"/><span className="font-bold tracking-tight text-foreground">TAPOUT</span><span className="mx-1">·</span>{t("Shop. Pay. Go.")}</div><div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-5"><a href="mailto:wahhabah@gmail.com" className="w-fit transition hover:text-primary"><span>{t("Contact")}:</span> wahhabah@gmail.com</a><span>{t("Fast checkout. Clear receipts. Every time.")}</span></div></div></footer>; }
function PageTitle({ eyebrow, title, body }: {eyebrow:string;title:string;body?:string}) { return <div className="mb-8 reveal"><div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-primary"><span className="h-px w-5 bg-cyan-400"/>{eyebrow}</div><h1 className="text-3xl font-extrabold tracking-[-.055em] md:text-[42px]">{title}</h1>{body&&<p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">{body}</p>}</div>; }
function LoadingGrid() { return <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{[1,2,3,4,5,6].map(i=><div key={i} className="overflow-hidden rounded-3xl border border-border bg-card"><div className="h-48 animate-pulse bg-muted"/><div className="space-y-3 p-5"><div className="h-4 w-2/3 animate-pulse rounded bg-muted"/><div className="h-3 w-1/2 animate-pulse rounded bg-muted"/></div></div>)}</div>; }
function ErrorState({ retry }: {retry:()=>void}) { const {t}=useLanguage(); return <div className="rounded-3xl border border-border bg-card px-6 py-14 text-center"><div className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/40"><X size={20}/></div><h3 className="font-bold">{t("That didn’t load")}</h3><p className="mt-2 text-sm text-muted-foreground">{t("Give it another try in a moment.")}</p><button onClick={retry} className="mt-5 rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-white" data-testid="button-retry">{t("Try again")}</button></div>; }
function EmptyState({ title, text, action, href='/stores' }: {title:string;text:string;action:string;href?:string}) { return <div className="rounded-[28px] border border-dashed border-border bg-card/70 px-6 py-16 text-center"><div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-secondary text-primary"><ShoppingBag size={22}/></div><h3 className="text-lg font-bold">{title}</h3><p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">{text}</p><Link href={href} className="mt-6 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white" data-testid="link-empty-action">{action}<ArrowRight size={15}/></Link></div>; }

function StoreCard({ store, featured=false }: {store:Store;featured?:boolean}) {
  const {t}=useLanguage();
  const toggle=useToggleFavorite();const client=useQueryClient();
  const {isSignedIn}=useUser();
  const favorites=useListFavorites({query:{enabled:isSignedIn,queryKey:getListFavoritesQueryKey()}});
  const guest=useGuestStore();
  const isGuestSaved=guest.favoriteStoreIds.includes(store.id);
  const [favoritePending,setFavoritePending]=useState(false);
  const favoriteLock=useRef(false);
  const isSaved=isSignedIn?Boolean(favorites.data?.stores.some(saved=>saved.id===store.id)):isGuestSaved;
  const onSave=async(event:ReactMouseEvent)=>{
    event.preventDefault();event.stopPropagation();
    if(favoriteLock.current) return;
    favoriteLock.current=true;setFavoritePending(true);
    try {
      const key=getListFavoritesQueryKey();
      await client.cancelQueries({queryKey:key});
      const current=client.getQueryData<Favorites>(key)??favorites.data;
      const wasSaved=Boolean(current?.stores.some(saved=>saved.id===store.id));
      const next=!wasSaved;
      client.setQueryData<Favorites>(key,withStoreFavorite(current,store,next));
      try {
        const result=await toggle.mutateAsync({data:{targetType:'store',targetId:store.id}});
        client.setQueryData<Favorites>(key,(latest)=>withStoreFavorite(latest,store,result.saved));
        void client.invalidateQueries({queryKey:getGetShoppingSummaryQueryKey()});
      } catch {
        client.setQueryData<Favorites>(key,(latest)=>withStoreFavorite(latest,store,wasSaved));
      }
    } finally {
      favoriteLock.current=false;setFavoritePending(false);
    }
  };
  const onGuestSave=(event:ReactMouseEvent)=>{event.preventDefault();event.stopPropagation();guest.toggleFavoriteStore(store.id);};
  return <article className={`group relative flex min-h-[310px] flex-col overflow-hidden rounded-[26px] border border-border bg-card card-lift ${featured?'md:min-h-[340px]':''}`} data-testid={`card-store-${store.id}`}>
    <div className="relative h-40 shrink-0 overflow-hidden bg-muted">
      <img src={store.imageUrl} alt="" aria-hidden="true" loading="lazy" decoding="async" className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.02]"/>
      <div className="absolute inset-0 bg-gradient-to-b from-slate-950/10 to-transparent"/>
      <div className="pointer-events-none relative z-20 flex items-start justify-between p-5"><span className="grid size-12 place-items-center rounded-2xl border border-white/50 bg-white/90 text-sm font-extrabold text-primary shadow-sm dark:border-white/10 dark:bg-slate-900/80">{store.logoText||store.name.slice(0,2).toUpperCase()}</span><div className="flex items-center gap-2"><span className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${store.status==='supported'?'bg-cyan-100 text-cyan-900 dark:bg-cyan-950 dark:text-cyan-200':'bg-muted text-muted-foreground'}`}>{t(store.status==='supported'?'TAPOUT READY':'COMING SOON')}</span><Show when="signed-in"><button onClick={onSave} disabled={toggle.isPending||favoritePending} className={`pointer-events-auto grid size-9 place-items-center rounded-full border transition ${isSaved?'border-slate-950 bg-slate-950 text-white shadow-sm dark:border-white dark:bg-white dark:text-slate-950':'border-border bg-background/95 text-muted-foreground hover:border-primary hover:text-primary'}`} aria-label={t(isSaved?"Remove saved shop":"Save shop")} aria-pressed={isSaved} data-testid={`button-favorite-store-${store.id}`}><Heart size={15} className={isSaved?'fill-current':''}/></button></Show><Show when="signed-out"><button onClick={onGuestSave} className={`pointer-events-auto grid size-9 place-items-center rounded-full border transition ${isSaved?'border-slate-950 bg-slate-950 text-white shadow-sm dark:border-white dark:bg-white dark:text-slate-950':'border-border bg-background/95 text-muted-foreground hover:border-primary hover:text-primary'}`} aria-label={t(isSaved?"Remove saved shop":"Save shop")} aria-pressed={isSaved} data-testid={`button-favorite-store-${store.id}`}><Heart size={15} className={isSaved?'fill-current':''}/></button></Show></div></div>
    </div>
    <Link href={`/stores/${store.id}`} className="absolute inset-0 z-10 rounded-[inherit]" aria-label={t("Browse {store}",{store:t(store.name)})}/>
    <div className="pointer-events-none relative z-20 flex-1 p-5 pt-4"><div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.15em] text-primary">{t(store.category)}<span className="h-1 w-1 rounded-full bg-cyan-400"/>{store.rating?`★ ${store.rating}`:t('Neighborhood pick')}</div><h3 className="text-xl font-extrabold tracking-tight">{t(store.name)}</h3><p className="mt-2 line-clamp-2 max-w-sm text-xs leading-5 text-muted-foreground">{t(store.description)}</p><div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3 text-[11px] text-muted-foreground"><span className="flex items-center gap-1"><MapPin size={12}/>{t(store.location)}</span><span>{t('{count} products',{count:store.productCount??0})} <ArrowRight className="ml-1 inline transition group-hover:translate-x-1" size={13}/></span></div></div>
  </article>;
}

function ProductCard({ product, storeName }: {product:Product; storeName?:string}) {
  const {t,formatMoney}=useLanguage();
  const showVariants = isWearableProductCategory(product.category);
  const toggle = useToggleFavorite();
  const client = useQueryClient();
  const {isSignedIn}=useUser();
  const favorites=useListFavorites({query:{enabled:isSignedIn,queryKey:getListFavoritesQueryKey()}});
  const guest = useGuestStore();
  const isGuestSaved = guest.favoriteProductIds.includes(product.id);
  const [favoritePending,setFavoritePending]=useState(false);
  const favoriteLock=useRef(false);
  const isSaved=isSignedIn?Boolean(favorites.data?.products.some(saved=>saved.id===product.id)):isGuestSaved;
  const [qrOpen, setQrOpen] = useState(false);
  const [selectedSize, setSelectedSize] = useState(() => product.sizes.length === 1 ? product.sizes[0] : "");
  const colorOptions = getProductColorOptions(product);
  const [selectedColor, setSelectedColor] = useState(() => colorOptions[0].value);
  const [imageUpdating, setImageUpdating] = useState(false);
  const selectedColorOption = colorOptions.find((option) => option.value === selectedColor) ?? colorOptions[0];
  const selectColor = (value: string) => {
    const nextOption = colorOptions.find((option) => option.value === value);
    if (nextOption && nextOption.imageUrl !== selectedColorOption.imageUrl) setImageUpdating(true);
    setSelectedColor(value);
  };
  const updateFavorite = async () => {
    if(favoriteLock.current) return;
    favoriteLock.current=true;setFavoritePending(true);
    try {
      const key=getListFavoritesQueryKey();
      await client.cancelQueries({queryKey:key});
      const current=client.getQueryData<Favorites>(key)??favorites.data;
      const wasSaved=Boolean(current?.products.some(saved=>saved.id===product.id));
      const next=!wasSaved;
      client.setQueryData<Favorites>(key,withProductFavorite(current,product,next));
      try {
        const result=await toggle.mutateAsync({data:{targetType:'product',targetId:product.id}});
        client.setQueryData<Favorites>(key,(latest)=>withProductFavorite(latest,product,result.saved));
        void client.invalidateQueries({queryKey:getGetShoppingSummaryQueryKey()});
      } catch {
        client.setQueryData<Favorites>(key,(latest)=>withProductFavorite(latest,product,wasSaved));
      }
    } finally {
      favoriteLock.current=false;setFavoritePending(false);
    }
  };
  const productUrl = getProductQrUrl(product.id);
  return <article className="group overflow-hidden rounded-[24px] border border-border bg-card card-lift" data-testid={`card-product-${product.id}`}>
      <Link href={`/products/${product.id}`} className="product-image relative flex h-60 items-center justify-center overflow-hidden" data-testid={`link-product-${product.id}`}><img key={selectedColorOption.imageUrl} src={selectedColorOption.imageUrl} alt={`${t(product.name)} · ${t(selectedColorOption.name)}`} loading="lazy" decoding="async" className="h-full w-full object-contain object-center p-4" onLoad={()=>setImageUpdating(false)} onError={e=>{setImageUpdating(false);(e.currentTarget as HTMLImageElement).style.display='none'}}/><span className="absolute left-3 top-3 rounded-full bg-background/90 px-3 py-1 text-[10px] font-bold text-muted-foreground">{t(product.category)}</span>{imageUpdating&&<span role="status" className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-background/10" data-testid={`status-product-image-${product.id}`}><Loader2 size={22} className="animate-spin text-primary"/><span className="sr-only">{t("Updating photo")}</span></span>}{product.featured&&<span className="absolute right-3 top-3 rounded-full bg-cyan-300 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-wide text-slate-950">{t("Staff pick")}</span>}</Link>
     <div className="p-4">
       <div className="flex items-start justify-between gap-2">
         <Link href={`/products/${product.id}`} className="font-bold leading-5 tracking-tight hover:text-primary" data-testid={`text-product-name-${product.id}`}>{t(product.name)}</Link>
         <div className="flex shrink-0 items-center gap-2">
            <Show when="signed-in"><button onClick={updateFavorite} disabled={toggle.isPending||favoritePending} className={`grid size-8 place-items-center rounded-full border transition ${isSaved?'border-slate-950 bg-slate-950 text-white shadow-sm dark:border-white dark:bg-white dark:text-slate-950':'border-border text-muted-foreground hover:border-primary hover:text-primary'}`} aria-label={t(isSaved?"Remove saved product":"Save product")} aria-pressed={isSaved} data-testid={`button-favorite-product-${product.id}`}><Heart size={15} className={isSaved?'fill-current':''}/></button></Show>
            <Show when="signed-out"><button onClick={()=>guest.toggleFavoriteProduct(product.id)} className={`grid size-8 place-items-center rounded-full border transition ${isSaved?'border-slate-950 bg-slate-950 text-white shadow-sm dark:border-white dark:bg-white dark:text-slate-950':'border-border text-muted-foreground hover:border-primary hover:text-primary'}`} aria-label={t(isSaved?"Remove saved product":"Save product")} aria-pressed={isSaved} data-testid={`button-favorite-product-${product.id}`}><Heart size={15} className={isSaved?'fill-current':''}/></button></Show>
         </div>
       </div>
       <div className="mt-1 flex min-h-12 items-center justify-between gap-3">
         <p className="text-xs text-muted-foreground">{t(product.unit)}</p>
         <button type="button" onClick={()=>setQrOpen(true)} className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-white p-1 transition hover:border-primary/60 hover:shadow-sm" aria-label={`${t("Show product QR code")}: ${t(product.name)}`} title={t("Show product QR code")} data-testid={`button-product-qr-${product.id}`}>
           <QRCodeSVG value={productUrl} size={40} level="M" fgColor="#102b4a" bgColor="#ffffff" />
         </button>
       </div>
         {showVariants&&<ProductColorSwatches productId={product.id} options={colorOptions} selected={selectedColor} onSelect={selectColor} compact/>}
        {showVariants&&<label className="mt-2 block">
         <span className="sr-only">{t("Choose a size for {product}",{product:t(product.name)})}</span>
         <select value={selectedSize} onChange={event=>setSelectedSize(event.target.value)} className="h-9 w-full rounded-lg border border-border bg-background px-2 text-xs font-semibold outline-none focus:border-primary" data-testid={`select-size-${product.id}`}>
           <option value="">{t("Choose size")}</option>
           {product.sizes.map(size=><option value={size} key={size}>{t(size)}</option>)}
         </select>
        </label>}
       <div className="mt-2 flex items-center justify-between">
         <span className="text-lg font-extrabold tracking-tight" data-testid={`text-price-${product.id}`}>{formatMoney(product.price)}</span>
          <AddButton product={product} size={selectedSize} color={selectedColor} storeName={storeName}/>
       </div>
       <ProductQrDialog product={product} value={productUrl} open={qrOpen} onOpenChange={setQrOpen}/>
     </div>
  </article>;
}

function getProductColorOptions(product: Product): ProductColorOption[] {
  return product.colorOptions?.length
    ? product.colorOptions
    : [{ value: "original", name: "Original", hex: "#8A8A84", imageUrl: product.imageUrl }];
}

const preloadedProductImages = new Set<string>();
function preloadProductImage(imageUrl: string) {
  if (!imageUrl || preloadedProductImages.has(imageUrl)) return;
  preloadedProductImages.add(imageUrl);
  const image = new Image();
  image.decoding = "async";
  image.src = imageUrl;
}

function ProductColorSwatches({productId,options,selected,onSelect,compact=false}: {productId:string;options:ProductColorOption[];selected:string;onSelect:(value:string)=>void;compact?:boolean}) {
  const {t}=useLanguage();
  const selectedOption=options.find(option=>option.value===selected)??options[0];
  return <div className={compact?"mt-2":"mt-7"}>
    <div className="mb-2 flex items-center gap-1.5 text-[11px] text-muted-foreground"><span>{t("Color")}</span><span className="font-bold text-foreground">{t(selectedOption.name)}</span></div>
    <div className="flex flex-wrap gap-2" role="group" aria-label={t("Available colors")}>
      {options.map(option=><button key={option.value} type="button" onPointerEnter={()=>preloadProductImage(option.imageUrl)} onFocus={()=>preloadProductImage(option.imageUrl)} onClick={()=>onSelect(option.value)} aria-pressed={selected===option.value} aria-label={t("Choose color {color}",{color:t(option.name)})} title={t(option.name)} className={`grid size-7 place-items-center rounded-full border transition ${selected===option.value?"border-primary ring-2 ring-primary/25 ring-offset-2 ring-offset-background":"border-border hover:border-primary/60"}`} style={{backgroundColor:option.hex}} data-testid={`button-product-color-${productId}-${option.value}`}><span className="sr-only">{t(option.name)}</span></button>)}
    </div>
  </div>;
}

function getProductQrUrl(productId: string) {
  return `${window.location.origin}${basePath}/products/${encodeURIComponent(productId)}`;
}

function ProductQrDialog({product, value, open, onOpenChange}: {product:Product;value:string;open:boolean;onOpenChange:(open:boolean)=>void}) {
  const {t}=useLanguage();
  const downloadQr = () => {
    const svg = document.getElementById(`product-qr-large-${product.id}`);
    if (!(svg instanceof SVGSVGElement)) return;
    const source = new XMLSerializer().serializeToString(svg);
    const url = URL.createObjectURL(new Blob([source], {type:"image/svg+xml;charset=utf-8"}));
    const link = document.createElement("a");
    const filename = product.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `product-${product.id}`;
    link.href = url;
    link.download = `tapout-${filename}-qr.svg`;
    link.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-2xl">
      <DialogHeader className="pr-7 text-center">
        <DialogTitle>{t("Product QR code")}</DialogTitle>
        <DialogDescription>{t("Scan to open {product}",{product:t(product.name)})}</DialogDescription>
      </DialogHeader>
      <div className="mx-auto rounded-xl bg-white p-4 shadow-sm" data-testid={`image-product-qr-${product.id}`}>
        <QRCodeSVG id={`product-qr-large-${product.id}`} value={value} size={256} level="H" includeMargin fgColor="#102b4a" bgColor="#ffffff" />
      </div>
      <p className="text-center text-sm font-bold">{t(product.name)}</p>
      <button type="button" onClick={downloadQr} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground transition hover:opacity-90" data-testid={`button-download-product-qr-${product.id}`}>
        <Download size={16}/>{t("Download QR code")}
      </button>
    </DialogContent>
  </Dialog>;
}

function AddButton({product, size, color, storeName}: {product:Product;size:string;color:string;storeName?:string}) {
  return <><Show when="signed-in"><CartAddAction product={product} size={size} color={color} storeName={storeName}/></Show><Show when="signed-out"><GuestCartAddAction product={product} size={size} color={color} storeName={storeName}/></Show></>;
}
function GuestCartAddAction({product,size,color,storeName}: {product:Product;size:string;color:string;storeName?:string}) {
  const {t}=useLanguage();
  const guest=useGuestStore();
  const [added,setAdded]=useState(false);
  const addItem=()=>{
    if(guest.cart.storeId && guest.cart.storeId!==product.storeId && guest.cart.items.length>0) {
      if(!window.confirm(t('Your cart contains items from another shop. Replace that cart with this shop?'))) return;
    }
    guest.addToCart(product, size, color, storeName);
    setAdded(true);
    window.setTimeout(()=>setAdded(false),1300);
  };
  return <button onClick={addItem} disabled={product.inStock===false||!size} className="grid size-9 place-items-center rounded-full bg-primary text-white transition hover:bg-blue-700 disabled:opacity-50" aria-label={t(added?"Added to cart":"Add to cart")} data-testid={`button-add-product-${product.id}`}>{added?<Check size={16}/>:<Plus size={17}/>}</button>;
}
function CartAddAction({product,size,color,storeName}: {product:Product;size:string;color:string;storeName?:string}) {
  const {t}=useLanguage();
  const add = useAddCartItem(); const clear = useClearCart();
  const cart = useGetCart(); const client=useQueryClient();
  const [added,setAdded]=useState(false);
  const [preparing,setPreparing]=useState(false);
  const addLock=useRef(false);
  const addItem=async()=>{
    if(addLock.current) return;
    addLock.current=true;setPreparing(true);
    try {
      const cartKey=getGetCartQueryKey();
      const summaryKey=getGetShoppingSummaryQueryKey();
      await Promise.all([
        client.cancelQueries({queryKey:cartKey}),
        client.cancelQueries({queryKey:summaryKey}),
      ]);
      const currentCart=client.getQueryData<Cart>(cartKey)??cart.data;
      const replaceOtherStore=!!currentCart?.storeId&&currentCart.storeId!==product.storeId&&(currentCart.items?.length??0)>0;
      if(replaceOtherStore&&!window.confirm(t('Your cart contains items from another shop. Replace that cart with this shop?'))) return;

      const previousCart=currentCart;
      let rollbackCart=previousCart;
      const previousSummary=client.getQueryData<ShoppingSummary>(summaryKey);
      let rollbackSummary=previousSummary;
      const optimisticCart=addCartItemOptimistically(previousCart,product,size,color,storeName);
      writeCartCache(client,optimisticCart);
      if(previousSummary) {
        const baseCount=previousSummary.activeStoreId===product.storeId?previousSummary.cartCount:0;
        client.setQueryData<ShoppingSummary>(summaryKey,{...previousSummary,cartCount:baseCount+1,activeStoreId:product.storeId});
      }
      try {
        if(replaceOtherStore) {
          const clearedCart=await clear.mutateAsync();
          rollbackCart=clearedCart;
          if(previousSummary) rollbackSummary={...previousSummary,cartCount:clearedCart.itemCount,activeStoreId:clearedCart.storeId};
        }
        const updatedCart=await add.mutateAsync({data:{productId:product.id,quantity:1,size,color}});
        writeCartCache(client,updatedCart);
        setAdded(true);window.setTimeout(()=>setAdded(false),1300);
      } catch {
        if(rollbackCart) writeCartCache(client,rollbackCart);
        else client.removeQueries({queryKey:cartKey,exact:true});
        if(rollbackSummary) client.setQueryData<ShoppingSummary>(summaryKey,rollbackSummary);
        void Promise.all([client.invalidateQueries({queryKey:cartKey}),client.invalidateQueries({queryKey:summaryKey})]);
      }
    } finally {
      addLock.current=false;setPreparing(false);
    }
  };
  const adding = add.isPending || clear.isPending || preparing;
  return <button onClick={()=>void addItem()} disabled={!size||adding||cart.isLoading||product.inStock===false} className="grid size-9 place-items-center rounded-full bg-primary text-white transition hover:bg-blue-700 disabled:opacity-50" aria-label={t(adding?"Adding to cart":added?"Added to cart":"Add to cart")} data-testid={`button-add-product-${product.id}`}>{adding?<Loader2 size={16} className="animate-spin"/>:added?<Check size={16}/>:<Plus size={17}/>}</button>;
}

function HomePage() {
  const {t,language}=useLanguage();
  const stores=useListStores(undefined,{query:{refetchInterval:30_000,refetchOnWindowFocus:true}});
  const supported=(stores.data??[]).filter(s=>s.status==='supported');
  const apparelCategories = new Set(["fashion", "menswear", "clothing", "apparel"]);
  const apparelStore = supported.find(s => s.category.toLowerCase() === "fashion")
    ?? supported.find(s => apparelCategories.has(s.category.toLowerCase()));
  const categoryPicks = [
    supported.find(s => s.category.toLowerCase() === "mugs"),
    apparelStore,
    supported.find(s => ["groceries", "grocery"].includes(s.category.toLowerCase())),
  ]
    .filter((store): store is Store => Boolean(store));
  const featuredIds = new Set(categoryPicks.map(store => store.id));
  const best = [...categoryPicks, ...supported.filter(store => !featuredIds.has(store.id))].slice(0, 3);
  const storeCategories=[...new Set((stores.data??[]).filter(s=>s.status==='supported').map(s=>s.category))];
  return <PageFrame>
    <section className="mb-20 grid items-center gap-12 pt-4 md:mb-28 md:grid-cols-[1.08fr_.92fr] lg:gap-16">
      <div className="max-w-[560px] reveal">
        <div className="mb-5 font-mono text-[11px] font-medium uppercase tracking-[.2em] text-muted-foreground">
          {t("A better way to shop")}
        </div>
        <h1 className={`text-[clamp(2.85rem,6.2vw,4.75rem)] font-extrabold leading-[1.04] text-foreground ${language==='ar'?'tracking-normal':'tracking-[-.05em]'}`}>
          {language==='ar'?<>تسوّق محلي<br/>كل ما تحتاجه<br/>بلا طوابير.</>:<>Shop Local.<br/>Skip the<br/>Cashier Line.</>}
        </h1>
        <p className="mt-6 max-w-md text-[15px] leading-7 text-muted-foreground">
          {t("Discover neighborhood shops for fashion, books, mugs, and groceries. Build a store-specific basket and keep every order and digital receipt in TAPOUT.")}
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-5">
          <Link href="/stores" className="inline-flex items-center gap-2.5 rounded-[4px] bg-primary px-6 py-3.5 text-[13px] font-semibold text-primary-foreground transition hover:opacity-90" data-testid="link-explore-stores">
            {t("Explore")}
            <ArrowUpRight size={15}/>
          </Link>
          <span className="inline-flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
            <CheckCircle2 size={14} className="text-primary"/>
            {t("Local shops · Instant digital receipt")}
          </span>
        </div>
      </div>
      <div className="relative reveal reveal-delay-2">
        <div className="relative aspect-[4/3.6] overflow-hidden rounded-[24px] bg-[#eaf3ff] dark:bg-[#102238]">
          <img src="/images/catalog/hero-editorial-menswear_2.jpg" alt={t("A navy jacket and white sneakers")} className="h-full w-full rounded-[24px] object-cover object-center"/>
          <div className="absolute bottom-5 start-5 bg-card/95 px-4 py-2.5 font-mono text-[11px] font-medium text-foreground shadow-sm backdrop-blur-sm">
            {t("Fashion, books, mugs, groceries, and more")}
          </div>
        </div>
      </div>
    </section>

    <section className="mb-10 flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="mb-2 font-mono text-[11px] uppercase tracking-[.18em] text-muted-foreground">{t("Curated shops, ready now")}</div>
        <h2 className="text-3xl font-extrabold tracking-[-.04em] text-foreground md:text-4xl">{t("The shops to know")}</h2>
      </div>
      <Link href="/stores" className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline" data-testid="link-view-all-stores">{t("All stores")}<ArrowUpRight size={14}/></Link>
    </section>
    {stores.isLoading?<LoadingGrid/>:stores.isError?<ErrorState retry={()=>void stores.refetch()}/>:best.length?<div className="grid gap-5 md:grid-cols-3">{best.map(s=><StoreCard key={s.id} store={s} featured/>)}</div>:<EmptyState title={t("Your neighborhood is next")} text={t("Participating shops will appear here as they join TAPOUT.")} action={t("Browse directory")}/>}
    {storeCategories.length>0&&<section className="my-14"><div className="mb-4 font-mono text-[11px] uppercase tracking-[.18em] text-muted-foreground">{t("Explore by category")}</div><div className="flex flex-wrap gap-3">{storeCategories.map(category=><Link key={category} href={`/stores?category=${encodeURIComponent(category)}`} className="rounded-[4px] border border-border bg-card px-5 py-3 text-sm font-semibold text-foreground transition hover:border-primary/60 hover:text-primary" data-testid={`link-store-category-${category.toLowerCase().replaceAll(' ','-')}`}>{t(category)}<ArrowUpRight className="ms-2 inline" size={14}/></Link>)}</div></section>}
    <section id="how-it-works" className="my-16 scroll-mt-28 md:my-24"><div className="mb-7"><div className="mb-2 font-mono text-[11px] uppercase tracking-[.18em] text-muted-foreground">{t("How it works")}</div><h2 className="text-3xl font-extrabold tracking-[-.045em] md:text-4xl">{t("Three steps. No queue.")}</h2></div><div className="grid gap-4 md:grid-cols-3">{[['01','Choose a local store','Browse a store and open its catalog directly in TAPOUT.'],['02','Build your basket','Add products from one store at a time and review the total.'],['03','Keep your digital receipt','Submit your order in-app and find its digital invoice in Purchases.']].map(([number,title,copy])=><article key={number} className="rounded-xl border border-border bg-card p-6"><span className="font-mono text-xs font-bold text-primary">{number}</span><h3 className="mt-5 text-lg font-extrabold">{t(title)}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{t(copy)}</p></article>)}</div></section>
    <section id="businesses" className="my-16 scroll-mt-28 grid gap-5 md:my-24 md:grid-cols-[1.1fr_.9fr]"><div className="rounded-xl bg-[#102b4a] p-7 text-white md:p-10"><div className="flex items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-[.2em] text-cyan-300"><ShieldCheck size={15}/>{t("Why choose TAPOUT")}</div><h2 className="mt-5 max-w-md text-3xl font-extrabold leading-tight tracking-[-.045em] md:text-4xl">{t("Know what’s happening at every step.")}</h2><p className="mt-4 max-w-md text-sm leading-6 text-blue-100/75">{t("One store per basket, clear totals before checkout, and order history with a digital invoice. Checkout is simulated for this demo; no payment is processed.")}</p><Link href="/stores" className="mt-7 inline-flex items-center gap-2 text-sm font-semibold text-cyan-300" data-testid="link-why-stores">{t("See participating shops")}<ArrowUpRight size={15}/></Link></div><div className="flex flex-col justify-between rounded-xl border border-border bg-card p-7 md:p-9"><Sparkles className="text-primary" size={22}/><div><div className="font-mono text-[10px] tracking-[.16em] text-muted-foreground">TAPOUT / 001</div><h3 className="mt-3 text-2xl font-extrabold tracking-tight">{t("For stores ready")}<br/>{t("to move forward.")}</h3><p className="mt-3 text-sm leading-6 text-muted-foreground">{t("Bring your shop into a faster, more connected customer experience.")}</p><a href="mailto:partners@tapout.app?subject=Join%20TAPOUT" className="mt-5 inline-flex items-center gap-2 rounded-[4px] bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-90" data-testid="link-join-tapout">{t("Join TAPOUT")}<ArrowUpRight size={15}/></a></div></div></section>
  </PageFrame>;
}

function StoresPage() {
  const {t}=useLanguage();
  const [search,setSearch]=useState('');const [category,setCategory]=useState(()=>new URLSearchParams(window.location.search).get('category')??'');
  const params=useMemo(()=>({search:search||undefined,category:category||undefined}),[search,category]);
  const stores=useListStores(params,{query:{refetchInterval:30_000,refetchOnWindowFocus:true}});
  const categories=[...new Set((stores.data??[]).map(s=>s.category))];
  return <PageFrame><PageTitle eyebrow={t("Store directory")} title={t("Your next stop starts here.")} body={t("Browse fashion, book, mug, and grocery shops across Kuwait.")}/>
    <div className="mb-7 flex flex-col gap-3 sm:flex-row"><label className="flex flex-1 items-center gap-3 rounded-2xl border border-border bg-card px-4"><Search size={17} className="text-muted-foreground"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={t("Search shops or neighborhoods")} className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" data-testid="input-store-search"/></label><div className="flex items-center gap-2 overflow-x-auto scrollbar-none"><button onClick={()=>setCategory('')} className={`whitespace-nowrap rounded-full px-4 py-2.5 text-xs font-bold ${!category?'bg-primary text-white':'border border-border bg-card text-muted-foreground'}`} data-testid="button-category-all">{t("All shops")}</button>{categories.map(c=><button key={c} onClick={()=>setCategory(c)} className={`whitespace-nowrap rounded-full px-4 py-2.5 text-xs font-bold ${category===c?'bg-primary text-white':'border border-border bg-card text-muted-foreground'}`} data-testid={`button-category-${c.toLowerCase().replaceAll(' ','-')}`}>{t(c)}</button>)}</div></div>
    {stores.isLoading?<LoadingGrid/>:stores.isError?<ErrorState retry={()=>void stores.refetch()}/>:stores.data?.length?<div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{stores.data.map(s=><StoreCard key={s.id} store={s}/>)}</div>:<EmptyState title={t("No shops match that search")} text={t("Try a different name, area, or category.")} action={t("Clear filters")} href="/stores"/>}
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

function findProductFromQr(value: string) {
  const raw = value.trim();
  let candidate = "";
  try {
    const url = new URL(raw, window.location.origin);
    candidate =
      url.pathname.match(/\/products\/([^/]+)\/?$/)?.[1] ??
      (url.protocol === "tapout:" && url.hostname === "product"
        ? url.pathname.split("/").filter(Boolean)[0]
        : "");
  } catch {
    candidate = "";
  }
  try {
    return decodeURIComponent(candidate || "");
  } catch {
    return "";
  }
}

function QRScannerPage() {
  const {t}=useLanguage();
  const stores = useListStores();
  const [qrValue, setQrValue] = useState("");
  const [storeId, setStoreId] = useState("");
  const [message, setMessage] = useState("");
  const [, setLocation] = useLocation();
  const handleScan = useCallback(
    (value: string) => {
      setQrValue(value);
      const productId = findProductFromQr(value);
      if (productId) {
        setStoreId("");
        setMessage("");
        setLocation(`/products/${encodeURIComponent(productId)}`);
        return;
      }
      const match = findStoreFromQr(value, stores.data ?? []);
      setStoreId(match);
      setMessage(
        match
          ? ""
          : t("That code is not connected to a TAPOUT product or store. Try another code or browse the store directory."),
      );
    },
    [stores.data,t,setLocation],
  );
  const onManualSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    handleScan(qrValue);
  };
  const store = stores.data?.find((item) => item.id === storeId);

  return (
    <PageFrame>
      <PageTitle
        eyebrow={t("Quick scan")}
        title={t("Scan a store or product QR code.")}
        body={t("Scan a product to open it directly, or scan a store code to identify the shop.")}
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
                {t("Paste QR code data")}
              </label>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  id="qr-code-data"
                  value={qrValue}
                  onChange={(event) => setQrValue(event.target.value)}
                  placeholder={t("Paste a product link, store ID, or QR data")}
                  className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary"
                  data-testid="input-qr-code-data"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white"
                  data-testid="button-lookup-qr-code"
                >
                  {t("Open product or find store")}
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
              {t("Manual alternative")}
            </div>
            <h2 className="mt-4 text-xl font-extrabold">{t("Choose a store directly.")}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              {t("QR scanning is optional. Browse participating stores and open a catalog at any time.")}
            </p>
            <Link
              href="/stores"
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white"
              data-testid="link-manual-store-directory"
            >
              {t("Browse stores")} <ArrowRight size={15} />
            </Link>
          </aside>
          {store && (
            <div className="lg:col-span-2">
              <div className="flex flex-col gap-5 rounded-[26px] border border-border bg-card p-5 sm:flex-row sm:items-center">
                <img
                  src={store.imageUrl}
                  alt=""
                  className="h-40 w-full rounded-2xl object-cover object-center sm:w-52"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold uppercase tracking-[.18em] text-primary">
                    {t(store.status === "supported" ? "TAPOUT ready" : "Coming soon")}
                  </div>
                  <h2 className="mt-2 text-xl font-extrabold">{t(store.name)}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t(store.category)} · {t(store.location)}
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
                        {t("Browse this store")} <ArrowRight size={15} />
                      </Link>
                    </Show>
                  </>
                ) : (
                  <span className="rounded-full bg-muted px-4 py-2 text-xs font-bold text-muted-foreground">
                    {t("Not accepting shopping sessions yet")}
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
  const {t}=useLanguage();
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
            t("Your active bag has items from another store. Clear it and start a bag for this store?"),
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
      setError(t("The store session could not be selected. Please try again."));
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
        {select.isPending ? t("Starting bag…") : t("Start shopping here")}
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
  const {t}=useLanguage();
  const [,setLocation]=useLocation();
  const {storeId=''}=useParams();
  const store=useGetStore(storeId,{query:{queryKey:getGetStoreQueryKey(storeId),enabled:!!storeId,refetchInterval:30_000,refetchOnWindowFocus:true}});
  const [search,setSearch]=useState('');
  const [gender,setGender]=useState<''|'men'|'women'>('');
  const [category,setCategory]=useState('');
  const [sort,setSort]=useState<'featured'|'price-asc'|'price-desc'|'name'>('featured');
  const goBack=()=>{if(window.history.length>1)window.history.back();else setLocation('/stores');};
  const catalog=useListProducts({storeId},{query:{refetchInterval:30_000,refetchOnWindowFocus:true}});
  const allProducts=catalog.data??[];
  const hasWearableSections = isWearableStoreCategory(store.data?.category ?? "");
  const menCount=allProducts.filter(p=>p.gender!=='women').length;
  const womenCount=allProducts.filter(p=>p.gender==='women'||p.gender==='unisex').length;
  const sectionProducts=gender?allProducts.filter(p=>p.gender===gender||p.gender==='unisex'):allProducts;
  const categories=[...new Set(sectionProducts.map(product=>product.category))];
  const activeCategory=categories.includes(category)?category:'';
  const products=useMemo(()=>sectionProducts
    .filter(product=>!activeCategory||product.category===activeCategory)
    .filter(product=>!search||`${product.name} ${product.category} ${product.description}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
    .sort((a,b)=>sort==='price-asc'?a.price-b.price
      :sort==='price-desc'?b.price-a.price
        :sort==='name'?a.name.localeCompare(b.name)
          :Number(b.featured)-Number(a.featured)||a.name.localeCompare(b.name)),
  [sectionProducts,activeCategory,search,sort]);
  return <PageFrame>{store.isLoading?<div className="h-72 animate-pulse rounded-3xl bg-muted"/>:store.isError||!store.data?<ErrorState retry={()=>void store.refetch()}/>:<>
       <div className="relative mb-10 overflow-hidden rounded-[30px] border border-border bg-card p-7 md:p-10">
          <img src={store.data.imageUrl} alt="" aria-hidden="true" loading="lazy" decoding="async" className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-100"/>
          <div className="absolute inset-0 bg-gradient-to-r from-background via-background/60 to-transparent"/>
         <div className="relative max-w-2xl">
           <div className="mb-6 flex flex-wrap items-center gap-3">
             <button type="button" onClick={goBack} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background/85 px-4 text-sm font-bold text-foreground transition hover:border-primary/50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label={t("Back")} data-testid="button-store-back"><ArrowLeft size={17}/>{t("Back")}</button>
             <Link href="/stores" className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-5 text-base font-extrabold text-primary transition hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-testid="link-back-stores"><ArrowLeft size={18}/>{t("All shops")}</Link>
           </div>
           <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.17em] text-primary">{t(store.data.category)}<span className="size-1 rounded-full bg-cyan-400"/>{t(store.data.location)}</div>
           <h1 className="text-4xl font-extrabold tracking-[-.06em] md:text-5xl">{t(store.data.name)}</h1>
           <p className="mt-4 max-w-xl text-sm leading-6 text-muted-foreground">{t(store.data.description)}</p>
           <div className="mt-5 flex gap-4 text-xs text-muted-foreground"><span className="flex items-center gap-1"><PackageCheck size={14}/>{t("{count} products",{count:store.data.productCount??0})}</span><span className="flex items-center gap-1"><BadgeCheck size={14}/>{t(store.data.status==='supported'?'TAPOUT ready':'Coming soon')}</span></div>
           {store.data.status==='supported'&&<div className="mt-5"><Show when="signed-in"><SelectStoreAction store={store.data}/></Show></div>}
         </div>
       </div>
       <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><div className="text-[10px] font-bold uppercase tracking-[.18em] text-primary">{t("The catalog")}</div><h2 className="mt-2 text-2xl font-extrabold tracking-tight">{t("Shop {store}",{store:t(store.data.name)})}</h2></div><div className="flex flex-col gap-3 sm:flex-row"><label className="flex items-center gap-2 rounded-xl border border-border bg-card px-3"><Search size={15} className="text-muted-foreground"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={t("Find a product")} className="h-10 w-full bg-transparent text-xs outline-none sm:w-56" data-testid="input-product-search"/></label><label className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs"><span className="text-muted-foreground">{t("Sort")}</span><select value={sort} onChange={e=>setSort(e.target.value as typeof sort)} className="h-10 bg-transparent font-bold outline-none" data-testid="select-product-sort"><option value="featured">{t("Featured")}</option><option value="price-asc">{t("Price: low to high")}</option><option value="price-desc">{t("Price: high to low")}</option><option value="name">{t("Name")}</option></select></label></div></div>
      {hasWearableSections&&<div className="mb-5 flex flex-wrap items-center gap-2" role="tablist" aria-label={t("Shop by section")}>
        <button role="tab" aria-selected={gender===''} onClick={()=>{setGender('');setCategory('');}} className={`inline-flex items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-bold transition ${gender===''?'bg-foreground text-background shadow-sm':'border border-border bg-card text-muted-foreground hover:text-foreground'}`} data-testid="button-section-all">{t("All sections")}<span className="text-xs opacity-70">{allProducts.length}</span></button>
        <button role="tab" aria-selected={gender==='men'} onClick={()=>{setGender('men');setCategory('');}} className={`inline-flex items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-bold transition ${gender==='men'?'bg-primary text-white shadow-sm':'border border-border bg-card text-muted-foreground hover:text-foreground'}`} data-testid="button-section-men">{t("Men")}<span className="text-xs opacity-80">{menCount}</span></button>
        <button role="tab" aria-selected={gender==='women'} onClick={()=>{setGender('women');setCategory('');}} className={`inline-flex items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-bold transition ${gender==='women'?'bg-primary text-white shadow-sm':'border border-border bg-card text-muted-foreground hover:text-foreground'}`} data-testid="button-section-women">{t("Women")}<span className="text-xs opacity-80">{womenCount}</span></button>
      </div>}
      {categories.length>0&&<div className="mb-5 flex flex-wrap gap-2"><button onClick={()=>setCategory('')} className={`rounded-full px-4 py-2 text-xs font-bold ${!activeCategory?'bg-primary text-white':'border border-border bg-card text-muted-foreground'}`} data-testid="button-product-category-all">{t("All products")}</button>{categories.map(item=><button key={item} onClick={()=>setCategory(item)} className={`rounded-full px-4 py-2 text-xs font-bold ${activeCategory===item?'bg-primary text-white':'border border-border bg-card text-muted-foreground'}`} data-testid={`button-product-category-${item.toLowerCase().replaceAll(' ','-')}`}>{t(item)}</button>)}</div>}
      {catalog.isLoading?<LoadingGrid/>:catalog.isError?<ErrorState retry={()=>void catalog.refetch()}/>:products.length?<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{products.map(p=><ProductCard key={p.id} product={p} storeName={store.data.name}/>)}</div>:activeCategory||search||gender?<div className="rounded-3xl border border-dashed border-border bg-card px-6 py-12 text-center"><h3 className="font-bold">{t("No products match these filters")}</h3><p className="mt-2 text-sm text-muted-foreground">{t("Try changing your search or category.")}</p><button onClick={()=>{setSearch('');setCategory('');setGender('');}} className="mt-4 rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-white" data-testid="button-clear-product-filters">{t("Clear filters")}</button></div>:<EmptyState title={t("Nothing on the shelf yet")} text={t("This shop’s catalog is being refreshed. Check back soon.")} action={t("Explore other shops")}/>}
  </>}</PageFrame>;
}

function ProductPage() {
  const {productId=''}=useParams();const product=useGetProduct(productId,{query:{queryKey:getGetProductQueryKey(productId),enabled:!!productId,refetchInterval:30_000,refetchOnWindowFocus:true}});
  return <PageFrame>{product.isLoading?<div className="grid gap-8 md:grid-cols-2"><div className="h-[430px] animate-pulse rounded-3xl bg-muted"/><div className="h-72 animate-pulse rounded-3xl bg-muted"/></div>:product.isError||!product.data?<ErrorState retry={()=>void product.refetch()}/>:<ProductDetail product={product.data}/>}</PageFrame>;
}
function ProductDetail({product}: {product:Product}) {
  const {t,formatMoney}=useLanguage();
  const showWearableVariants = isWearableProductCategory(product.category);
  const sectionLabel=product.gender==='women'?'Women':product.gender==='unisex'?'Unisex':'Men';
  const [selectedSize,setSelectedSize]=useState(()=>product.sizes.length===1?product.sizes[0]:"");
  const colorOptions=useMemo(()=>getProductColorOptions(product),[product]);
  const [selectedColor,setSelectedColor]=useState(()=>colorOptions[0].value);
  const [imageUpdating,setImageUpdating]=useState(false);
  const selectedColorOption=colorOptions.find(option=>option.value===selectedColor)??colorOptions[0];
  const selectColor=(value:string)=>{
    const nextOption=colorOptions.find(option=>option.value===value);
    if(nextOption&&nextOption.imageUrl!==selectedColorOption.imageUrl)setImageUpdating(true);
    setSelectedColor(value);
  };
  useEffect(()=>{
    setSelectedSize(product.sizes.length===1?product.sizes[0]:"");
    setSelectedColor(colorOptions[0].value);
    setImageUpdating(false);
  },[product.id,product.sizes,colorOptions]);
  return <>
    <Link href={`/stores/${product.storeId}`} className="mb-7 inline-flex items-center gap-2 text-xs font-bold text-muted-foreground hover:text-primary" data-testid="link-product-store"><ArrowLeft size={14}/>{t("Back to shop")}</Link>
    <div className="grid gap-8 md:grid-cols-[1.08fr_.92fr]">
      <div className="product-image relative flex items-center justify-center overflow-hidden rounded-[24px] border border-border"><img key={selectedColorOption.imageUrl} src={selectedColorOption.imageUrl} alt={`${t(product.name)} · ${t(selectedColorOption.name)}`} loading="eager" decoding="async" className="h-[340px] w-full rounded-[inherit] object-contain object-center p-4 md:h-[490px]" onLoad={()=>setImageUpdating(false)} onError={()=>setImageUpdating(false)} data-testid={`img-product-${product.id}`}/>{imageUpdating&&<span role="status" className="pointer-events-none absolute inset-0 grid place-items-center bg-background/10" data-testid={`status-product-image-${product.id}`}><Loader2 size={26} className="animate-spin text-primary"/><span className="sr-only">{t("Updating photo")}</span></span>}</div>
      <div className="flex flex-col justify-center">
        <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em] text-primary">{showWearableVariants&&<><span>{t(sectionLabel)}</span><span className="size-1 rounded-full bg-cyan-400"/></>}<span>{t(product.category)}</span></div>
        <h1 className="mt-3 text-4xl font-extrabold tracking-[-.06em] md:text-5xl" data-testid={`text-product-title-${product.id}`}>{t(product.name)}</h1>
        <p className="mt-3 text-sm text-muted-foreground">{t(product.unit)}</p>
        <div className="mt-7 text-3xl font-extrabold">{formatMoney(product.price)}</div>
        <p className="mt-6 max-w-lg text-sm leading-7 text-muted-foreground">{t(product.description)}</p>
        {showWearableVariants&&<ProductColorSwatches productId={product.id} options={colorOptions} selected={selectedColor} onSelect={selectColor}/>}
        {showWearableVariants&&<div className="mt-7">
          <div className="mb-2 text-xs font-bold">{t("Available sizes")}</div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("Available sizes")}>{product.sizes.map(size=><button type="button" key={size} onClick={()=>setSelectedSize(size)} aria-pressed={selectedSize===size} className={`min-w-12 rounded-xl border px-3 py-2 text-xs font-bold transition ${selectedSize===size?'border-primary bg-primary text-primary-foreground':'border-border bg-card hover:border-primary/50'}`} data-testid={`button-product-size-${product.id}-${size.replaceAll(' ','-')}`}>{t(size)}</button>)}</div>
        </div>}
        <div className="mt-8 flex items-center gap-2 text-xs text-muted-foreground"><span className={`size-2 rounded-full ${product.inStock===false?'bg-amber-500':'bg-emerald-500'}`}/>{t(product.inStock===false?'Currently unavailable':'Available at this shop')}</div>
        <div className="mt-7 flex gap-3"><AddButton product={product} size={selectedSize} color={selectedColor}/><span className="self-center text-xs text-muted-foreground">{t("Add to your active shop basket")}</span></div>
        {product.specifications?.length? <div className="mt-9 border-t border-border pt-5"><h2 className="mb-3 text-xs font-bold uppercase tracking-[.14em]">{t("Details")}</h2><ul className="space-y-2">{product.specifications.map((s,i)=><li key={i} className="flex gap-2 text-xs text-muted-foreground"><Check size={14} className="text-primary"/>{t(s)}</li>)}</ul></div>:null}
      </div>
    </div>
  </>;
}

function AuthGate({children}: {children:ReactNode}) { const {t}=useLanguage(); return <><Show when="signed-in">{children}</Show><Show when="signed-out"><div className="mx-auto max-w-xl py-20 text-center"><div className="mx-auto mb-5 grid size-14 place-items-center rounded-2xl bg-secondary text-primary"><ShieldCheck/></div><h1 className="text-3xl font-extrabold tracking-tight">{t("Your TAPOUT, all in one place.")}</h1><p className="mt-3 text-sm leading-6 text-muted-foreground">{t("Sign in to sync your saved shops, active basket, and purchase history across devices, or keep shopping as a guest.")}</p><div className="mt-6 flex flex-wrap items-center justify-center gap-3"><Link href="/sign-in" className="inline-flex rounded-full bg-primary px-6 py-3 text-sm font-bold text-white" data-testid="link-gate-sign-in">{t("Sign in to continue")}</Link><Link href="/stores" className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-6 py-3 text-sm font-bold text-foreground hover:border-primary/50" data-testid="link-gate-guest">{t("Continue as a guest")}<ArrowRight size={15}/></Link></div></div></Show></>; }

function CartPage() { return <PageFrame><Show when="signed-in"><CartContents/></Show><Show when="signed-out"><GuestCartContents/></Show></PageFrame>; }
function ShoppingBagsPage() { return <PageFrame><Show when="signed-in"><CartContents bagMode/></Show><Show when="signed-out"><GuestCartContents bagMode/></Show></PageFrame>; }

function GuestCartContents({bagMode=false}: {bagMode?:boolean}) {
  const {t,formatMoney}=useLanguage();
  const guest=useGuestStore();
  const [,setLocation]=useLocation();
  const checkout=useCheckoutGuest();
  const [paymentEmail,setPaymentEmail]=useState("");
  const c=guest.cart;
  const onCheckout=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    if(!c.storeId||!paymentEmail.trim()) return;
    checkout.mutate({
      data:{
        storeId:c.storeId,
        paymentEmail:paymentEmail.trim(),
        items:c.items.map(({product,size,color,quantity})=>({productId:product.id,size,color,quantity})),
      },
    },{
      onSuccess:result=>{
        if(result.checkoutUrl) savePaymentLink(result.order.id,result.checkoutUrl,result.emailDelivery);
        guest.addGuestOrder(result.order,result.guestAccessToken);
        setLocation(`/purchases/${result.order.id}${result.checkoutUrl?"":"?checkout=setup"}`);
      },
    });
  };
  if(!c.items.length) {
    return <><PageTitle eyebrow={t(bagMode?"Shopping bags":"Your basket")} title={t(bagMode?"No active shopping bag yet.":"Nothing in your basket yet.")} body={t("Shopping as a guest — add items from any store without signing in.")}/><EmptyState title={t(bagMode?"Choose a store to start a bag":"A good shop is a good start")} text={t("Choose a store and add products to its store-specific bag.")} action={t("Explore")}/></>;
  }
  return <>
    <PageTitle eyebrow={t(bagMode?"Shopping bags":"Your basket")} title={t(bagMode?"Your active store bag.":"Ready when you are.")} body={t("Shopping as a guest. Each bag stays with one store and saves your receipt on this device.")}/>
    <div className="grid gap-7 lg:grid-cols-[1fr_340px]">
      <section className="overflow-hidden rounded-[26px] border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div><div className="text-[10px] font-bold uppercase tracking-[.15em] text-primary">{t("Active store bag")}</div><div className="mt-1 font-extrabold">{t(c.storeName ?? "Selected store")}</div></div>
          <button onClick={()=>window.confirm(t("Remove every item from this bag?"))&&guest.clearCart()} className="text-xs font-bold text-muted-foreground hover:text-red-500" data-testid="button-clear-cart">{t("Clear bag")}</button>
        </div>
        {c.items.map(({product,quantity,size,color})=>{
          const option=getProductColorOptions(product).find(item=>item.value===color)??getProductColorOptions(product)[0];
          return <div key={`${product.id}:${size}:${color}`} className="flex items-center gap-4 border-b border-border px-4 py-4 last:border-0 sm:px-5" data-testid={`row-cart-item-${product.id}-${size}-${color}`}>
            <div className="product-image size-[68px] shrink-0 overflow-hidden rounded-2xl"><img src={option.imageUrl} alt={`${t(product.name)} · ${t(option.name)}`} loading="lazy" decoding="async" className="h-full w-full object-contain object-center p-1"/></div>
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-bold">{t(product.name)}</div><div className="mt-1 text-xs text-muted-foreground">{formatMoney(product.price)} / {t(product.unit)}{isWearableProductCategory(product.category)&&<> · {t("Size {size}",{size})} · {t("Color")}: {t(option.name)}</>}</div>
              <div className="mt-3 flex items-center gap-2"><button onClick={()=>guest.updateQuantity(product.id,size,color,quantity-1)} className="grid size-7 place-items-center rounded-full border border-border" aria-label={t("Decrease quantity")} data-testid={`button-decrease-${product.id}-${size}-${color}`}><Minus size={13}/></button><span className="w-5 text-center text-xs font-bold">{quantity}</span><button onClick={()=>guest.updateQuantity(product.id,size,color,quantity+1)} className="grid size-7 place-items-center rounded-full border border-border" aria-label={t("Increase quantity")} data-testid={`button-increase-${product.id}-${size}-${color}`}><Plus size={13}/></button><button onClick={()=>guest.removeFromCart(product.id,size,color)} className="ms-2 text-[10px] font-bold text-muted-foreground hover:text-red-500" data-testid={`button-remove-${product.id}-${size}-${color}`}>{t("Remove")}</button></div>
            </div>
            <div className="font-bold">{formatMoney(product.price*quantity)}</div>
          </div>;
        })}
      </section>
      <aside className="h-fit rounded-[26px] border border-border bg-card p-5">
        <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">{t("Items")}</span><span className="font-bold">{c.itemCount}</span></div>
        <div className="mt-3 flex items-center justify-between text-sm"><span className="text-muted-foreground">{t("Subtotal")}</span><span className="font-bold">{formatMoney(c.subtotal)}</span></div>
        <div className="my-5 border-t border-border"/>
        <div className="flex items-end justify-between"><span className="text-sm font-bold">{t("Order total")}</span><span className="text-2xl font-extrabold">{formatMoney(c.subtotal)}</span></div>
        <p className="mt-4 rounded-xl bg-secondary/60 p-3 text-[11px] leading-5 text-secondary-foreground">{t("This checkout is simulated. No payment will be processed.")}</p>
        <div className="mt-3 rounded-xl border border-border p-3 text-[11px] leading-5 text-muted-foreground">
          {t("Want an account for future orders?")}
          {" "}
          <Link href="/sign-in" className="font-bold text-primary underline-offset-4 hover:underline" data-testid="link-guest-checkout-sign-in">{t("Sign in")}</Link>
          {" · "}
          <Link href="/sign-up" className="font-bold text-primary underline-offset-4 hover:underline" data-testid="link-guest-checkout-sign-up">{t("Sign up")}</Link>
          <span className="block">{t("You can also complete this order as a guest.")}</span>
        </div>
        <form onSubmit={onCheckout} className="mt-5">
          <label className="block text-xs font-semibold">{t("Email for the payment link")}
            <input type="email" autoComplete="email" required maxLength={320} value={paymentEmail} onChange={event=>setPaymentEmail(event.target.value)} className="mt-2 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm font-normal outline-none focus:border-primary" data-testid="input-guest-payment-email"/>
          </label>
          <p className="mt-2 text-[11px] leading-5 text-muted-foreground">{t("We’ll email the demo payment link to this address and show it on your receipt.")}</p>
          <button type="submit" disabled={checkout.isPending} className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-3.5 text-sm font-bold text-white transition hover:bg-blue-700 disabled:opacity-50" data-testid="button-checkout">{checkout.isPending?t("Creating order and payment link"):t("Create order and payment link")}<ArrowRight size={15}/></button>
          {checkout.isError&&<p className="mt-3 text-xs text-red-500" data-testid="status-checkout-error">{t("We couldn’t submit the order. Please try again.")}</p>}
        </form>
        <div className="mt-4 flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground"><ShieldCheck size={13}/>{t("Guest checkout active")}</div>
      </aside>
    </div>
  </>;
}
function CartContents({bagMode=false}: {bagMode?:boolean}) {
  const {t,formatMoney}=useLanguage();
  const {user}=useUser();
  const cart=useGetCart();const update=useUpdateCartItem();const remove=useRemoveCartItem();const clear=useClearCart();const checkout=useCheckout();const client=useQueryClient();const [,setLocation]=useLocation();
  const [cartActionError,setCartActionError]=useState(false);
  const [anonymousPaymentEmail,setAnonymousPaymentEmail]=useState("");
  const cartActionLock=useRef(false);
  const [cartActionPending,setCartActionPending]=useState(false);
  const refresh=()=>Promise.all([client.invalidateQueries({queryKey:getGetCartQueryKey()}),client.invalidateQueries({queryKey:getGetShoppingSummaryQueryKey()})]);
  const mutateCart=async(change:(current:Cart)=>Cart,request:()=>Promise<Cart>)=>{
    if(cartActionLock.current) return;
    cartActionLock.current=true;setCartActionPending(true);
    setCartActionError(false);
    try {
      const cartKey=getGetCartQueryKey();
      const summaryKey=getGetShoppingSummaryQueryKey();
      await Promise.all([
        client.cancelQueries({queryKey:cartKey}),
        client.cancelQueries({queryKey:summaryKey}),
      ]);
      const previous=client.getQueryData<Cart>(cartKey)??cart.data;
      if(!previous) return;
      const previousSummary=client.getQueryData<ShoppingSummary>(summaryKey);
      writeCartCache(client,change(previous));
      try {
        const updated=await request();
        writeCartCache(client,updated);
      } catch {
        writeCartCache(client,previous);
        if(previousSummary) client.setQueryData<ShoppingSummary>(summaryKey,previousSummary);
        setCartActionError(true);
        void refresh();
      }
    } finally {
      cartActionLock.current=false;setCartActionPending(false);
    }
  };
  const cartMutationPending=update.isPending||remove.isPending||clear.isPending||cartActionPending;
  const onCheckout=(event?:FormEvent<HTMLFormElement>)=>{
    event?.preventDefault();
    const paymentEmail=user?.isAnonymous?anonymousPaymentEmail.trim():"";
    if(user?.isAnonymous&&!paymentEmail) return;
    checkout.mutate({data:paymentEmail?{paymentEmail}:{}},{onSuccess:order=>{
      void refresh();
      void client.invalidateQueries({queryKey:getListOrdersQueryKey()});
      if(order.checkoutUrl) savePaymentLink(order.id,order.checkoutUrl,order.emailDelivery);
      setLocation(`/purchases/${order.id}${order.checkoutUrl?"":"?checkout=setup"}`);
    }});
  };
  if(cart.isLoading) return <><PageTitle eyebrow={t(bagMode?"Shopping bags":"Your basket")} title={t(bagMode?"Loading your active bag":"Loading your basket")}/><div className="h-64 animate-pulse rounded-3xl bg-muted"/></>;
  if(cart.isError) return <><PageTitle eyebrow={t(bagMode?"Shopping bags":"Your basket")} title={t(bagMode?"Your active bag":"Your basket")}/><ErrorState retry={()=>void cart.refetch()}/></>;
  if(!cart.data?.items?.length) {
    if(bagMode&&cart.data?.storeId) return <><PageTitle eyebrow={t("Shopping bags")} title={t("Your active store session.")} body={t("This bag is reserved for one store. Add products from its catalog to continue.")}/><div className="flex flex-col gap-5 rounded-[26px] border border-border bg-card p-6 sm:flex-row sm:items-center"><div className="grid size-14 place-items-center rounded-2xl bg-secondary text-primary"><ShoppingBag size={23}/></div><div className="flex-1"><div className="text-[10px] font-bold uppercase tracking-[.16em] text-primary">{t("Selected store")}</div><h2 className="mt-1 text-lg font-extrabold">{cart.data.storeName}</h2><p className="mt-1 text-sm text-muted-foreground">{t("Your store-specific bag is empty.")}</p></div><Link href={`/stores/${cart.data.storeId}`} className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white" data-testid="link-resume-shopping-session">{t("Resume shopping")}<ArrowRight size={15}/></Link></div></>;
    return <><PageTitle eyebrow={t(bagMode?"Shopping bags":"Your basket")} title={t(bagMode?"No active shopping bag yet.":"Nothing in your basket yet.")}/><EmptyState title={t(bagMode?"Choose a store to start a bag":"A good shop is a good start")} text={t("Choose a store and add products to its store-specific bag.")} action={t("Discover shops")}/></>;
  }
  const c=cart.data;
  return <>
    <PageTitle eyebrow={t(bagMode?"Shopping bags":"Your basket")} title={t(bagMode?"Your active store bag.":"Ready when you are.")} body={t("Each bag stays with one store. Checkout is simulated; no payment will be processed.")}/>
    {cartActionError&&<p role="alert" className="mb-4 rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-700 dark:text-red-300" data-testid="status-cart-update-error">{t("We couldn’t update your cart. Please try again.")}</p>}
    <div className="grid gap-7 lg:grid-cols-[1fr_340px]">
      <section className="overflow-hidden rounded-[26px] border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div><div className="text-[10px] font-bold uppercase tracking-[.15em] text-primary">{t("Active store bag")}</div><div className="mt-1 font-extrabold">{t(c.storeName ?? "Selected store")}</div></div>
          <button onClick={()=>window.confirm(t("Remove every item from this bag?"))&&mutateCart(current=>cartWithItems(current,[]),()=>clear.mutateAsync())} disabled={cartMutationPending} className="text-xs font-bold text-muted-foreground hover:text-red-500 disabled:opacity-50" data-testid="button-clear-cart">{t("Clear bag")}</button>
        </div>
        {c.items.map(({product,quantity,size,color,lineTotal})=>{
          const option=getProductColorOptions(product).find(item=>item.value===color)??getProductColorOptions(product)[0];
          return <div key={`${product.id}:${size}:${color}`} className="flex items-center gap-4 border-b border-border px-4 py-4 last:border-0 sm:px-5" data-testid={`row-cart-item-${product.id}-${size}-${color}`}>
            <div className="product-image size-[68px] shrink-0 overflow-hidden rounded-2xl"><img src={option.imageUrl} alt={`${t(product.name)} · ${t(option.name)}`} loading="lazy" decoding="async" className="h-full w-full object-contain object-center p-1"/></div>
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-bold">{t(product.name)}</div><div className="mt-1 text-xs text-muted-foreground">{formatMoney(product.price)} / {t(product.unit)}{isWearableProductCategory(product.category)&&<> · {t("Size {size}",{size})} · {t("Color")}: {t(option.name)}</>}</div>
              <div className="mt-3 flex items-center gap-2"><button onClick={()=>mutateCart(current=>cartWithItems(current,current.items.map(item=>item.product.id===product.id&&item.size===size&&item.color===color?{...item,quantity:Math.max(0,quantity-1),lineTotal:Math.round(product.price*Math.max(0,quantity-1)*100)/100}:item).filter(item=>item.quantity>0)),()=>update.mutateAsync({productId:product.id,size,color,data:{quantity:Math.max(0,quantity-1)}}))} disabled={cartMutationPending} className="grid size-7 place-items-center rounded-full border border-border disabled:opacity-50" aria-label={t("Decrease quantity")} data-testid={`button-decrease-${product.id}-${size}-${color}`}><Minus size={13}/></button><span className="w-5 text-center text-xs font-bold">{quantity}</span><button onClick={()=>mutateCart(current=>cartWithItems(current,current.items.map(item=>item.product.id===product.id&&item.size===size&&item.color===color?{...item,quantity:quantity+1,lineTotal:Math.round(product.price*(quantity+1)*100)/100}:item)),()=>update.mutateAsync({productId:product.id,size,color,data:{quantity:quantity+1}}))} disabled={cartMutationPending} className="grid size-7 place-items-center rounded-full border border-border disabled:opacity-50" aria-label={t("Increase quantity")} data-testid={`button-increase-${product.id}-${size}-${color}`}><Plus size={13}/></button><button onClick={()=>mutateCart(current=>cartWithItems(current,current.items.filter(item=>item.product.id!==product.id||item.size!==size||item.color!==color)),()=>remove.mutateAsync({productId:product.id,size,color}))} disabled={cartMutationPending} className="ms-2 text-[10px] font-bold text-muted-foreground hover:text-red-500 disabled:opacity-50" data-testid={`button-remove-${product.id}-${size}-${color}`}>{t("Remove")}</button></div>
            </div>
            <div className="font-bold">{formatMoney(lineTotal)}</div>
          </div>;
        })}
      </section>
      <aside className="h-fit rounded-[26px] border border-border bg-card p-5">
        <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">{t("Items")}</span><span className="font-bold">{c.itemCount}</span></div>
        <div className="mt-3 flex items-center justify-between text-sm"><span className="text-muted-foreground">{t("Subtotal")}</span><span className="font-bold">{formatMoney(c.subtotal)}</span></div>
        <div className="my-5 border-t border-border"/>
        <div className="flex items-end justify-between"><span className="text-sm font-bold">{t("Order total")}</span><span className="text-2xl font-extrabold">{formatMoney(c.subtotal)}</span></div>
        <p className="mt-4 rounded-xl bg-secondary/60 p-3 text-[11px] leading-5 text-secondary-foreground">{t("This checkout is simulated. No payment will be processed.")}</p>
        {user?.isAnonymous&&<div className="mt-3 rounded-xl border border-primary/20 bg-primary/[.04] p-3 text-[11px] leading-5 text-muted-foreground">
          {t("Want to keep this basket in your account?")}
          <Link href="/sign-up" className="ms-1 font-bold text-primary underline-offset-4 hover:underline" data-testid="link-guest-checkout-create-account">{t("Create an account")}</Link>
          <span className="block">{t("You can still place this order as a guest.")}</span>
        </div>}
        {user?.isAnonymous
          ? <form onSubmit={onCheckout} className="mt-5">
              <label className="block text-xs font-semibold">{t("Email for the payment link")}
                <input type="email" autoComplete="email" required maxLength={320} value={anonymousPaymentEmail} onChange={event=>setAnonymousPaymentEmail(event.target.value)} className="mt-2 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm font-normal outline-none focus:border-primary" data-testid="input-guest-payment-email"/>
              </label>
              <p className="mt-2 text-[11px] leading-5 text-muted-foreground">{t("We’ll email the demo payment link to this address and show it on your receipt.")}</p>
              <button type="submit" disabled={checkout.isPending} className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-3.5 text-sm font-bold text-white transition hover:bg-blue-700 disabled:opacity-50" data-testid="button-checkout">{checkout.isPending?t("Creating order and payment link"):t("Create order and payment link")}<ArrowRight size={15}/></button>
              {checkout.isError&&<p className="mt-3 text-xs text-red-500" data-testid="status-checkout-error">{t("We couldn’t submit the order. Please try again.")}</p>}
            </form>
          : <>
              <p className="mt-3 rounded-xl border border-border p-3 text-[11px] leading-5 text-muted-foreground">{t("We’ll email the demo payment link to {email} and show it on your receipt.",{email:user?.primaryEmailAddress?.emailAddress??""})}</p>
              <button onClick={()=>onCheckout()} disabled={checkout.isPending} className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-3.5 text-sm font-bold text-white transition hover:bg-blue-700 disabled:opacity-50" data-testid="button-checkout">{checkout.isPending?t("Creating order and payment link"):t("Create order and payment link")}<ArrowRight size={15}/></button>
              {checkout.isError&&<p className="mt-3 text-xs text-red-500" data-testid="status-checkout-error">{t("We couldn’t submit the order. Please try again.")}</p>}
            </>}
        <div className="mt-4 flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground"><ShieldCheck size={13}/>{t("Secure order details")}</div>
      </aside>
    </div>
  </>;
}

function FavoritesPage() {return <PageFrame><Show when="signed-in"><FavoritesContents/></Show><Show when="signed-out"><GuestFavoritesContents/></Show></PageFrame>}
function GuestFavoritesContents() {
  const {t}=useLanguage();
  const guest=useGuestStore();
  const stores=useListStores();
  const savedStores=(stores.data??[]).filter(s=>guest.favoriteStoreIds.includes(s.id));
  return <><PageTitle eyebrow={t("Saved for later")} title={t("Your shortlist.")} body={t("Shops and products saved on this device as a guest.")}/>
    {!savedStores.length && !guest.favoriteProductIds.length ? <EmptyState title={t("Keep the good ones close")} text={t("Tap the heart on any shop or product and it’ll be waiting here.")} action={t("Explore")}/> : <div className="space-y-8">
      {savedStores.length>0&&<section><h2 className="mb-4 text-lg font-extrabold">{t("Saved shops")}</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{savedStores.map(s=><StoreCard key={s.id} store={s}/>)}</div></section>}
      {guest.favoriteProductIds.length>0&&<section><h2 className="mb-4 text-lg font-extrabold">{t("Saved products")} ({guest.favoriteProductIds.length})</h2><div className="flex flex-wrap gap-3">{guest.favoriteProductIds.map(id=><Link key={id} href={`/products/${id}`} className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2.5 text-sm font-bold hover:border-primary/50 hover:text-primary">{id}<ArrowRight size={14}/></Link>)}</div></section>}
    </div>}
  </>;
}
function FavoritesContents() {
  const {t}=useLanguage();
  const fav=useListFavorites();
  return <><PageTitle eyebrow={t("Saved for later")} title={t("Your shortlist.")} body={t("Shops and products you’ve kept close.")}/>
    {fav.isLoading?<LoadingGrid/>:fav.isError?<ErrorState retry={()=>void fav.refetch()}/>:!fav.data?.stores.length&&!fav.data?.products.length?<EmptyState title={t("Keep the good ones close")} text={t("Save a shop or product and it’ll be waiting here.")} action={t("Find a shop")}/>:<div className="space-y-10">{fav.data.stores.length>0&&<section><h2 className="mb-4 text-lg font-extrabold">{t("Saved shops")}</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{fav.data.stores.map(s=><StoreCard key={s.id} store={s}/>)}</div></section>}{fav.data.products.length>0&&<section><h2 className="mb-4 text-lg font-extrabold">{t("Saved products")}</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{fav.data.products.map(p=><ProductCard key={p.id} product={p}/>)}</div></section>}</div>}
  </>;
}
function PurchasesPage() {return <PageFrame><Show when="signed-in"><PurchasesContents/></Show><Show when="signed-out"><GuestPurchasesContents/></Show></PageFrame>}
function GuestPurchasesContents() {
  const {t,formatDate,formatMoney}=useLanguage();
  const guest=useGuestStore();
  return <><PageTitle eyebrow={t("Your orders")} title={t("Every trip, accounted for.")} body={t("Guest orders and digital receipts saved on this device.")}/>
    {!guest.orders.length?<EmptyState title={t("Your first order is still ahead")} text={t("When you check out at a participating shop as a guest, your order and digital invoice will show up here.")} action={t("Explore")}/>:<div className="space-y-3">{guest.orders.map(o=><Link href={`/purchases/${o.id}`} key={o.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 transition hover:border-primary/40" data-testid={`card-order-${o.id}`}><div className="flex items-center gap-4"><div className="grid size-12 place-items-center rounded-2xl bg-secondary text-primary"><ReceiptText size={20}/></div><div><div className="font-bold">{t(o.store.name)}</div><div className="mt-1 text-xs text-muted-foreground">{t("Order {number}",{number:o.orderNumber})} · {formatDate(o.createdAt)}</div></div></div><div className="flex items-center gap-4"><span className="rounded-full bg-amber-100 px-3 py-1.5 text-[10px] font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-200">{t("Pending payment")}</span><span className="font-extrabold">{formatMoney(o.total)}</span><ArrowRight size={16} className="text-muted-foreground"/></div></Link>)}</div>}
  </>;
}
function PurchasesContents() {
  const {t,formatDate,formatMoney}=useLanguage();
  const orders=useListOrders();
  return <><PageTitle eyebrow={t("Your orders")} title={t("Every trip, accounted for.")} body={t("Order history and digital invoices are always within reach.")}/>
    {orders.isLoading?<div className="space-y-3">{[1,2,3].map(i=><div key={i} className="h-24 animate-pulse rounded-2xl bg-muted"/>)}</div>:orders.isError?<ErrorState retry={()=>void orders.refetch()}/>:!orders.data?.length?<EmptyState title={t("Your first order is still ahead")} text={t("When you check out at a participating shop, your order and digital invoice will show up here.")} action={t("Browse shops")}/>:<div className="space-y-3">{orders.data.map(o=><Link href={`/purchases/${o.id}`} key={o.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 transition hover:border-primary/40" data-testid={`card-order-${o.id}`}><div className="flex items-center gap-4"><div className="grid size-12 place-items-center rounded-2xl bg-secondary text-primary"><ReceiptText size={20}/></div><div><div className="font-bold">{t(o.store.name)}</div><div className="mt-1 text-xs text-muted-foreground">{t("Order {number}",{number:o.orderNumber})} · {formatDate(o.createdAt)}</div></div></div><div className="flex items-center gap-4"><span className={`rounded-full px-3 py-1.5 text-[10px] font-bold ${o.paymentStatus==='paid'?'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200':'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'}`} data-testid={`status-payment-${o.id}`}>{t(o.paymentStatus==='paid'?'Paid':'Pending payment')}</span><span className="font-extrabold">{formatMoney(o.total)}</span><ArrowRight size={16} className="text-muted-foreground"/></div></Link>)}</div>}
  </>;
}

function SimulatedPaymentEmailPreview({email,orderNumber,paymentLink,emailDelivery,onResend,resending}: {email:string;orderNumber:string;paymentLink:string;emailDelivery?:string;onResend?:()=>void;resending?:boolean}) {
  const {t}=useLanguage();
  const isSent=emailDelivery==="sent";
  const isRestricted=emailDelivery==="test_recipient_restricted";
  return <div className="mt-5 rounded-2xl border border-primary/20 bg-primary/[.04] p-4" data-testid="card-simulated-email-preview">
    <div className="text-[10px] font-bold uppercase tracking-[.15em] text-primary">{t(isSent?"Payment link sent":"Demo payment link ready")}</div>
    <div className="mt-2 text-sm font-bold">{t("Payment link for order {number}",{number:orderNumber})}</div>
    <div className="mt-1 text-xs text-muted-foreground">{t("To: {email}",{email})}</div>
    <p className="mt-3 text-xs leading-5 text-muted-foreground">
      {isSent
        ? t("We sent the demo payment link to {email}. Check your inbox or spam folder, or open it below.",{email})
        : isRestricted
          ? t("Resend test mode only delivers to the Resend account email until a sending domain is verified. You can still open the demo link below.")
          : t("We couldn’t send the email to {email} right now, but your demo link is ready below.",{email})}
    </p>
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <a href={paymentLink} className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white" data-testid="link-open-test-payment">{t("Open demo checkout")}<ArrowRight size={15}/></a>
      {onResend&&<button type="button" onClick={onResend} disabled={resending} className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-3 text-xs font-bold text-foreground disabled:opacity-50" data-testid="button-resend-payment-email">{resending?t("Sending email..."):t("Resend email")}</button>}
    </div>
  </div>;
}

function DemoCheckoutPage() {
  const {t}=useLanguage();
  const {orderId=""}=useParams();
  return <PageFrame>
    <PageTitle eyebrow={t("Demo checkout")} title={t("Payment link preview")} body={t("This is a university-project demo. No payment is being processed.")}/>
    <section className="max-w-2xl rounded-[26px] border border-border bg-card p-6 md:p-8" data-testid="card-demo-checkout">
      <div className="text-[10px] font-bold uppercase tracking-[.15em] text-primary">{t("Simulated checkout")}</div>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">{t("This link does not charge anyone. The order remains pending.")}</p>
      <Link href={`/purchases/${encodeURIComponent(orderId)}`} className="mt-6 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white" data-testid="link-demo-checkout-receipt">{t("Back to order receipt")}<ArrowRight size={15}/></Link>
    </section>
  </PageFrame>;
}

function PurchaseDetailPage() {
  const {t,formatDate,formatMoney}=useLanguage();
  const {isSignedIn,user}=useUser();
  const guest=useGuestStore();
  const {orderId=''}=useParams();
  const guestOrder=guest.orders.find(o=>o.id===orderId);
  const [paymentLink,setPaymentLink]=useState(()=>loadPaymentLink(orderId));
  const [guestPaymentEmail,setGuestPaymentEmail]=useState(()=>guestOrder?.paymentEmail??"");
  const checkoutReturn=new URLSearchParams(window.location.search).get("checkout");
  const confirmPayment=checkoutReturn==="success";
  const pollPaymentUntil=useState(()=>Date.now()+60_000)[0];
  const order=useGetOrder(orderId,{query:{
    queryKey:getGetOrderQueryKey(orderId),
    enabled:!!orderId&&Boolean(isSignedIn)&&!guestOrder,
    refetchInterval:query=>confirmPayment&&Date.now()<pollPaymentUntil&&query.state.data?.paymentStatus!=="paid"?2000:false,
  }});
  const guestOrderQuery=useGetGuestOrder(orderId,{
    query:{
      enabled:!!orderId&&Boolean(guestOrder?.guestAccessToken),
      refetchInterval:query=>confirmPayment&&Date.now()<pollPaymentUntil&&query.state.data?.paymentStatus!=="paid"?2000:false,
    },
    request:{headers:{"x-guest-access-token":guestOrder?.guestAccessToken??""}},
  });
  const signedRetry=useCreateCheckoutSession();
  const guestRetry=useCreateGuestCheckoutSession({
    request:{headers:{"x-guest-access-token":guestOrder?.guestAccessToken??""}},
  });
  useEffect(()=>{
    if(guestOrderQuery.data) {
      guest.updateGuestOrder(guestOrderQuery.data);
      if(guestOrderQuery.data.paymentEmail) setGuestPaymentEmail(guestOrderQuery.data.paymentEmail);
    }
  },[guestOrderQuery.data,guest.updateGuestOrder]);
  const retrySignedCheckout=()=>signedRetry.mutate({orderId},{onSuccess:result=>{
    savePaymentLink(orderId,result.checkoutUrl,result.emailDelivery);
    setPaymentLink({checkoutUrl:result.checkoutUrl,emailDelivery:result.emailDelivery});
  }});
  const sendGuestPaymentEmail=()=>{
    if(!guestPaymentEmail.trim()) return;
    guestRetry.mutate({orderId,data:{paymentEmail:guestPaymentEmail.trim()}},{onSuccess:result=>{
      savePaymentLink(orderId,result.checkoutUrl,result.emailDelivery);
      setPaymentLink({checkoutUrl:result.checkoutUrl,emailDelivery:result.emailDelivery});
      if(guestOrder) guest.updateGuestOrder({...guestOrder,paymentEmail:guestPaymentEmail.trim(),checkoutMessage:undefined});
    }});
  };
  const retryGuestCheckout=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    sendGuestPaymentEmail();
  };
  const signedPaymentEmail=order.data?.paymentEmail??user?.primaryEmailAddress?.emailAddress??"";
  if(guestOrder) {
    return <PageFrame>
      <Link href="/purchases" className="mb-7 inline-flex items-center gap-2 text-xs font-bold text-muted-foreground" data-testid="link-orders-back"><ArrowLeft size={14}/>{t("Purchase history")}</Link>
      <PageTitle eyebrow={t("Digital invoice")} title={t("Order {number}",{number:guestOrder.orderNumber})} body={`${t(guestOrder.store.name)} · ${formatDate(guestOrder.createdAt,{dateStyle:'medium',timeStyle:'short'})}`}/>
      <div className="max-w-3xl rounded-[26px] border border-border bg-card p-5 md:p-7">
          {guestOrder.items.map((item,i)=><div key={i} className="flex items-center justify-between border-b border-border py-4 first:pt-0"><div className="flex items-center gap-3"><img src={item.imageUrl} alt="" loading="lazy" decoding="async" className="size-14 rounded-xl bg-muted object-contain object-center p-1"/><div><div className="text-sm font-bold">{t(item.name)}</div><div className="mt-1 text-xs text-muted-foreground">{item.quantity} × {formatMoney(item.price)} / {t(item.unit)}{hasSavedVariantDetails(item.size,item.color)&&<> · {t("Size {size}",{size:item.size??"One Size"})} · {t("Color")}: {t(item.color??"Original")}</>}</div></div></div><span className="font-bold">{formatMoney(item.lineTotal)}</span></div>)}
        <div className="mt-5 flex justify-between text-sm"><span className="text-muted-foreground">{t("Subtotal")}</span><span>{formatMoney(guestOrder.subtotal)}</span></div>
        <div className="mt-3 flex justify-between text-lg font-extrabold"><span>{t("Order total")}</span><span>{formatMoney(guestOrder.total)}</span></div>
        <div className="mt-5 flex items-center gap-2 rounded-xl bg-secondary/70 p-3 text-xs font-semibold text-secondary-foreground"><Clock3 size={15}/>{t("Payment status:")} {t(guestOrder.paymentStatus==="paid"?"Paid":"Pending payment")}</div>
        {confirmPayment&&guestOrder.paymentStatus!=="paid"&&<p className="mt-3 text-xs text-muted-foreground">{t("Stripe received the test payment. TAPOUT is checking for confirmation. Refresh if it does not update soon.")}</p>}
        {checkoutReturn==="cancelled"&&<p className="mt-3 text-xs text-muted-foreground">{t("Checkout was cancelled. No payment was completed.")}</p>}
        {!paymentLink&&checkoutReturn==="setup"&&!guestOrder.checkoutMessage&&<p className="mt-3 text-xs text-muted-foreground">{t("The payment link could not be created. Please try again.")}</p>}
        {!paymentLink&&guestOrder.checkoutMessage&&<p className="mt-3 text-xs text-muted-foreground">{t("The payment link could not be created. Please try again.")}</p>}
        {guestOrder.paymentStatus!=="paid"&&<form onSubmit={retryGuestCheckout} className="mt-5">
          {!guestOrder.paymentEmail&&<label className="block max-w-sm text-xs font-semibold">{t("Email for the payment link")}
            <input type="email" autoComplete="email" required maxLength={320} value={guestPaymentEmail} onChange={event=>setGuestPaymentEmail(event.target.value)} className="mt-2 w-full rounded-xl border border-border bg-background px-4 py-3 text-sm font-normal outline-none focus:border-primary" data-testid="input-guest-payment-email-retry"/>
          </label>}
          {paymentLink&&guestPaymentEmail
            ? <SimulatedPaymentEmailPreview email={guestPaymentEmail} orderNumber={guestOrder.orderNumber} paymentLink={paymentLink.checkoutUrl} emailDelivery={paymentLink.emailDelivery} onResend={sendGuestPaymentEmail} resending={guestRetry.isPending}/>
            : <><button type="submit" disabled={guestRetry.isPending||!guestPaymentEmail.trim()} className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white disabled:opacity-50" data-testid="button-retry-payment">{guestRetry.isPending?t("Sending demo payment link"):t("Send demo payment link")}<ArrowRight size={15}/></button>
               <p className="mt-3 max-w-lg text-xs leading-5 text-muted-foreground">{t("We’ll email the demo payment link and show it here.")}</p></>}
        </form>}
        {guestRetry.isError&&<p className="mt-3 text-xs text-red-500">{t("The payment link could not be created. Please try again.")}</p>}
      </div>
    </PageFrame>;
  }
  return <PageFrame><AuthGate>{order.isLoading?<div className="h-72 animate-pulse rounded-3xl bg-muted"/>:order.isError||!order.data?<ErrorState retry={()=>void order.refetch()}/>:<>
    <Link href="/purchases" className="mb-7 inline-flex items-center gap-2 text-xs font-bold text-muted-foreground" data-testid="link-orders-back"><ArrowLeft size={14}/>{t("Purchase history")}</Link>
    <PageTitle eyebrow={t("Digital invoice")} title={t("Order {number}",{number:order.data.orderNumber})} body={`${t(order.data.store.name)} · ${formatDate(order.data.createdAt,{dateStyle:'medium',timeStyle:'short'})}${order.data.sessionNumber?` · ${order.data.sessionNumber}`:''}`}/>
    <div className="max-w-3xl rounded-[26px] border border-border bg-card p-5 md:p-7">
        {order.data.items.map((item,i)=><div key={i} className="flex items-center justify-between border-b border-border py-4 first:pt-0"><div className="flex items-center gap-3"><img src={item.imageUrl} alt="" loading="lazy" decoding="async" className="size-14 rounded-xl bg-muted object-contain object-center p-1"/><div><div className="text-sm font-bold">{t(item.name)}</div><div className="mt-1 text-xs text-muted-foreground">{item.quantity} × {formatMoney(item.price)} / {t(item.unit)}{hasSavedVariantDetails(item.size,item.color)&&<> · {t("Size {size}",{size:item.size??"One Size"})} · {t("Color")}: {t(item.color??"Original")}</>}</div><div className={`mt-1 text-[10px] font-semibold ${item.verifiedAt?'text-emerald-700 dark:text-emerald-300':'text-muted-foreground'}`}>{t(item.verifiedAt?"Product verified by store":"Awaiting store verification")}</div></div></div><span className="font-bold">{formatMoney(item.lineTotal)}</span></div>)}
      <div className="mt-5 flex justify-between text-sm"><span className="text-muted-foreground">{t("Subtotal")}</span><span>{formatMoney(order.data.subtotal)}</span></div>
      <div className="mt-3 flex justify-between text-lg font-extrabold"><span>{t("Order total")}</span><span>{formatMoney(order.data.total)}</span></div>
      <div className="mt-5 flex items-center gap-2 rounded-xl bg-secondary/70 p-3 text-xs font-semibold text-secondary-foreground"><Clock3 size={15}/>{t("Payment status:")} {t(order.data.paymentStatus==='paid'?'Paid':'Pending payment')}</div>
      {confirmPayment&&order.data.paymentStatus!=="paid"&&<p className="mt-3 text-xs text-muted-foreground">{t("Stripe received the test payment. TAPOUT is checking for confirmation. Refresh if it does not update soon.")}</p>}
      {checkoutReturn==="cancelled"&&<p className="mt-3 text-xs text-muted-foreground">{t("Checkout was cancelled. No payment was completed.")}</p>}
      {!paymentLink&&checkoutReturn==="setup"&&!order.data.checkoutMessage&&<p className="mt-3 text-xs text-muted-foreground">{t("The payment link could not be created. Please try again.")}</p>}
      {!paymentLink&&order.data.checkoutMessage&&<p className="mt-3 text-xs text-muted-foreground">{t("The payment link could not be created. Please try again.")}</p>}
      {order.data.paymentStatus!=="paid"&&signedPaymentEmail&&<div className="mt-5">
        {paymentLink
          ? <SimulatedPaymentEmailPreview email={signedPaymentEmail} orderNumber={order.data.orderNumber} paymentLink={paymentLink.checkoutUrl} emailDelivery={paymentLink.emailDelivery} onResend={retrySignedCheckout} resending={signedRetry.isPending}/>
          : <><button onClick={retrySignedCheckout} disabled={signedRetry.isPending} className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white disabled:opacity-50" data-testid="button-retry-payment">{signedRetry.isPending?t("Sending demo payment link"):t("Send demo payment link")}<ArrowRight size={15}/></button>
            <p className="mt-3 max-w-lg text-xs leading-5 text-muted-foreground">{t("We’ll email the demo payment link to {email} and show it on your receipt.",{email:signedPaymentEmail})}</p></>}
      </div>}
      {order.data.paymentStatus!=="paid"&&!signedPaymentEmail&&<p className="mt-5 text-xs text-red-500">{t("Add an email address to your account before creating a payment link.")}</p>}
      {signedRetry.isError&&<p className="mt-3 text-xs text-red-500">{t("The payment link could not be created. Please try again.")}</p>}
      <Link href={`/verification/${order.data.id}`} className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white" data-testid="link-exit-verification"><ShieldCheck size={15}/>{t("Check exit status")}<ArrowRight size={15}/></Link>
    </div>
  </>}</AuthGate></PageFrame>;
}

function ExitVerificationPage() {
  const {t,formatDate}=useLanguage();
  const {isSignedIn}=useUser();
  const {orderId=''}=useParams();
  const order=useGetOrder(orderId,{query:{queryKey:getGetOrderQueryKey(orderId),enabled:!!orderId&&Boolean(isSignedIn)}});
  const latest=useGetLatestExitVerification(orderId,{query:{queryKey:getGetLatestExitVerificationQueryKey(orderId),enabled:!!orderId&&Boolean(isSignedIn)}});
  const verification=useCreateExitVerification();
  const client=useQueryClient();
  const result=verification.data??latest.data?.verification??undefined;
  const isCleared=result?.result==='cleared';
  const resultLabel=result?({
    cleared:"Verification cleared",
    blocked_pending_payment:"Blocked: payment is pending",
    blocked_order_not_ready:"Blocked: order is not ready",
    blocked_unverified_products:"Blocked: products are not verified",
    blocked_missing_session:"Blocked: session record is missing",
  }[result.result]):"No verification check run yet";
  return <PageFrame><AuthGate>
    {order.isLoading?<div className="h-72 animate-pulse rounded-3xl bg-muted"/>:order.isError||!order.data?<ErrorState retry={()=>void order.refetch()}/>:<>
      <PageTitle eyebrow={t("Smart exit verification")} title={t("Run a demo exit check")} body={`${t("Order {number}",{number:order.data.orderNumber})} · ${t(order.data.store.name)}`}/>
      <div className="max-w-2xl rounded-[26px] border border-border bg-card p-6">
        <div className={`flex items-start gap-4 rounded-2xl p-5 ${isCleared?'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100':'bg-amber-50 text-amber-950 dark:bg-amber-950/50 dark:text-amber-100'}`}>
          {isCleared?<CheckCircle2 className="mt-0.5 shrink-0" size={22}/>:<Clock3 className="mt-0.5 shrink-0" size={22}/>}
          <div><h2 className="font-extrabold">{t(resultLabel)}</h2><p className="mt-1 text-sm leading-6">{t(result?"The check used the current TAPOUT order record.":"Run the check to record the current order and product-verification status.")}</p></div>
        </div>
        <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-xs font-semibold text-muted-foreground">{t("Payment status")}</dt><dd className="mt-1 font-bold">{t(order.data.paymentStatus==='paid'?'Paid':'Pending payment')}</dd></div>
          <div><dt className="text-xs font-semibold text-muted-foreground">{t("Order status")}</dt><dd className="mt-1 font-bold">{t(order.data.status)}</dd></div>
          <div><dt className="text-xs font-semibold text-muted-foreground">{t("Products verified")}</dt><dd className="mt-1 font-bold">{result?`${result.verifiedItemCount} / ${result.totalItemCount}`:`${order.data.items.filter(item=>item.verifiedAt).length} / ${order.data.items.length}`}</dd></div>
          {result&&<div><dt className="text-xs font-semibold text-muted-foreground">{t("Last check")}</dt><dd className="mt-1 font-bold">{formatDate(result.checkedAt,{dateStyle:'medium',timeStyle:'short'})}</dd></div>}
        </dl>
        <button onClick={()=>verification.mutate({orderId},{onSuccess:()=>void client.invalidateQueries({queryKey:getGetLatestExitVerificationQueryKey(orderId)})})} disabled={verification.isPending} className="mt-5 inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-700 disabled:opacity-50" data-testid="button-run-exit-check">{verification.isPending?t("Checking order"):t(result?"Run check again":"Run demo check")}<ShieldCheck size={15}/></button>
        {verification.isError&&<p className="mt-3 text-sm font-semibold text-red-600" data-testid="text-exit-check-error">{t("The check could not be recorded. Try again.")}</p>}
        {latest.isError&&<p className="mt-3 text-xs text-amber-700 dark:text-amber-300">{t("Could not load the previous check. You can still run a new one.")}</p>}
        <p className="mt-5 rounded-xl border border-border bg-secondary/40 p-4 text-xs leading-5 text-muted-foreground" data-testid="notice-exit-verification-limit">
          {t("This is a demo status check based on the TAPOUT order record. No store POS, payment gateway, exit sensor, or physical security verification is connected.")}
        </p>
        <Link href={`/purchases/${order.data.id}`} className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-primary" data-testid="link-verification-receipt"><ReceiptText size={16}/>{t("Return to digital receipt")}<ArrowRight size={15}/></Link>
      </div>
    </>}
  </AuthGate></PageFrame>;
}

function ProfilePage() { return <PageFrame><Show when="signed-in"><ProfileContents/></Show><Show when="signed-out"><GuestProfileContents/></Show></PageFrame>; }
function GuestProfileContents() {
  const {t}=useLanguage();
  const guest=useGuestStore();
  return <><PageTitle eyebrow={t("Guest mode")} title={t("Shopping as a guest.")} body={t("No account required. Your basket, saved items, and receipts stay right here on this device.")}/>
    <div className="grid gap-6 lg:grid-cols-[1.1fr_.9fr]">
      <section className="rounded-[26px] border border-border bg-card p-6">
        <div className="flex items-center gap-4 border-b border-border pb-6">
          <div className="grid size-16 place-items-center rounded-full bg-secondary text-xl font-extrabold text-primary"><UserRound size={26}/></div>
          <div><h2 className="font-extrabold">{t("Guest shopper")}</h2><p className="mt-1 text-sm text-muted-foreground">{t("Sign in any time if you want to sync across devices.")}</p></div>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/stores" className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-700" data-testid="link-guest-explore">{t("Explore")}<ArrowRight size={15}/></Link>
          <Link href="/sign-in" className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-5 py-3 text-sm font-bold text-foreground hover:border-primary/50" data-testid="link-guest-sign-in">{t("Sign in")}</Link>
          <Link href="/sign-up" className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-5 py-3 text-sm font-bold text-foreground hover:border-primary/50" data-testid="link-guest-sign-up">{t("Create account")}</Link>
        </div>
      </section>
      <section className="rounded-[26px] border border-border bg-card p-6">
        <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-primary"><Activity size={14}/>{t("Shopping activity")}</div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-secondary/50 p-3"><div className="text-xl font-extrabold">{guest.orders.length}</div><div className="mt-1 text-[10px] text-muted-foreground">{t("Orders")}</div></div>
          <div className="rounded-xl bg-secondary/50 p-3"><div className="text-xl font-extrabold">{guest.favoriteStoreIds.length+guest.favoriteProductIds.length}</div><div className="mt-1 text-[10px] text-muted-foreground">{t("Saved")}</div></div>
          <div className="rounded-xl bg-secondary/50 p-3"><div className="text-xl font-extrabold">{guest.cart.itemCount}</div><div className="mt-1 text-[10px] text-muted-foreground">{t("Bag items")}</div></div>
        </div>
        <div className="mt-5 flex items-center justify-between rounded-2xl border border-border p-4"><div><div className="text-sm font-bold">{t("Appearance")}</div><div className="mt-1 text-xs text-muted-foreground">{t("Switch between light and dark mode")}</div></div><ThemeToggle/></div>
      </section>
    </div>
  </>;
}
function ProfileContents() {
  const {t,formatDate}=useLanguage();
  const {user,isLoaded}=useUser();const {signOut}=useSupabaseAuth();
  const [copiedUserId,setCopiedUserId]=useState(false);
  const summary=useGetShoppingSummary();
  const cart=useGetCart();
  const orders=useListOrders();
  const sessions=useListShoppingSessions();
  if(!isLoaded)return <div className="h-64 animate-pulse rounded-3xl bg-muted"/>;
  const recentOrder=orders.data?.[0];
  return <><PageTitle eyebrow={t("My account")} title={t("Your TAPOUT profile.")} body={t("Personal information, account settings, and a summary of your shopping activity.")}/>
    <div className="grid gap-6 lg:grid-cols-[1.1fr_.9fr]">
      <section className="rounded-[26px] border border-border bg-card p-6">
        <div className="flex items-center gap-4 border-b border-border pb-6">
          <div className="grid size-16 place-items-center rounded-full bg-primary text-xl font-extrabold text-white">{user?.firstName?.[0]??'T'}{user?.lastName?.[0]??''}</div>
          <div><h2 className="font-extrabold">{user?.fullName??t('TAPOUT shopper')}</h2><p className="mt-1 text-sm text-muted-foreground">{user?.primaryEmailAddress?.emailAddress}</p></div>
        </div>
        <h3 className="mt-5 text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">{t("Personal information")}</h3>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-secondary/50 p-3"><dt className="text-[10px] font-semibold text-muted-foreground">{t("First name")}</dt><dd className="mt-1 text-sm font-bold">{user?.firstName||t('Not provided')}</dd></div>
          <div className="rounded-xl bg-secondary/50 p-3"><dt className="text-[10px] font-semibold text-muted-foreground">{t("Last name")}</dt><dd className="mt-1 text-sm font-bold">{user?.lastName||t('Not provided')}</dd></div>
          <div className="rounded-xl bg-secondary/50 p-3 sm:col-span-2"><dt className="text-[10px] font-semibold text-muted-foreground">{t("Email address")}</dt><dd className="mt-1 break-all text-sm font-bold">{user?.primaryEmailAddress?.emailAddress||t('Not provided')}</dd></div>
        </dl>
        <div className="mt-3 rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><div className="text-[10px] font-semibold text-muted-foreground">{t("Your Supabase Auth user ID")}</div><div className="mt-1 break-all font-mono text-xs font-bold">{user?.id}</div></div><button type="button" onClick={()=>{if(user?.id)void navigator.clipboard.writeText(user.id).then(()=>setCopiedUserId(true)).catch(()=>setCopiedUserId(false))}} className="rounded-full border border-border px-3 py-2 text-[11px] font-bold hover:border-primary/50">{t(copiedUserId?"Copied":"Copy ID")}</button></div>
          <p className="mt-2 text-[10px] leading-4 text-muted-foreground">{t("Add this ID to TAPOUT_BUSINESS_ADMIN_USER_IDS in Replit environment settings to enable membership administration.")}</p>
        </div>
      </section>
      <section className="rounded-[26px] border border-border bg-card p-6">
        <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-primary"><Activity size={14}/>{t("Shopping activity")}</div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-secondary/50 p-3"><div className="text-xl font-extrabold">{orders.data?.length??0}</div><div className="mt-1 text-[10px] text-muted-foreground">{t("Orders")}</div></div>
          <div className="rounded-xl bg-secondary/50 p-3"><div className="text-xl font-extrabold">{summary.data?.favoriteCount??0}</div><div className="mt-1 text-[10px] text-muted-foreground">{t("Saved")}</div></div>
          <div className="rounded-xl bg-secondary/50 p-3"><div className="text-xl font-extrabold">{cart.data?.itemCount??0}</div><div className="mt-1 text-[10px] text-muted-foreground">{t("Bag items")}</div></div>
        </div>
        {recentOrder&&<Link href={`/purchases/${recentOrder.id}`} className="mt-4 flex items-center gap-3 rounded-xl border border-border p-3 hover:border-primary/40" data-testid="link-profile-recent-order"><ReceiptText className="shrink-0 text-primary" size={17}/><span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{t("Latest: {store}",{store:recentOrder.store.name})}</span><span className="mt-1 block text-[10px] text-muted-foreground">{t("Order {number}",{number:recentOrder.orderNumber})} · {formatDate(recentOrder.createdAt)}</span></span><ArrowRight size={14}/></Link>}
      </section>
    </div>
    <section className="mt-6 rounded-[26px] border border-border bg-card p-6" data-testid="section-session-history">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="text-lg font-extrabold">{t("Shopping sessions")}</h3><p className="mt-1 text-sm text-muted-foreground">{t("Your recent in-store shopping sessions.")}</p></div>
        <Link href="/bags" className="text-xs font-bold text-primary">{t("Shopping bags")}<ArrowRight className="ms-1 inline" size={13}/></Link>
      </div>
      {sessions.isLoading?<div className="mt-4 h-20 animate-pulse rounded-2xl bg-muted"/>:sessions.isError?<button onClick={()=>void sessions.refetch()} className="mt-4 text-sm font-semibold text-primary">{t("Could not load sessions. Try again.")}</button>:!sessions.data?.length?<p className="mt-4 rounded-2xl bg-secondary/40 p-4 text-sm text-muted-foreground">{t("No shopping sessions yet.")}</p>:<div className="mt-4 divide-y divide-border">{sessions.data.map(session=><div key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-1 last:pb-1"><div className="min-w-0"><div className="font-bold">{t(session.storeName)}</div><div className="mt-1 text-xs text-muted-foreground">{session.sessionNumber} · {formatDate(session.startedAt)} · {session.itemCount} {t("Items")}</div></div><div className="flex items-center gap-3"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${session.status==='active'?'bg-cyan-50 text-cyan-800 dark:bg-cyan-950/50 dark:text-cyan-200':'bg-secondary text-muted-foreground'}`}>{t(session.status==='checked_out'?"Checked out":session.status==='abandoned'?"Abandoned":"Active")}</span>{session.orderId?<Link href={`/purchases/${session.orderId}`} className="text-xs font-bold text-primary">{t("View order")}<ArrowRight className="ms-1 inline" size={12}/></Link>:session.status==='active'?<Link href="/cart" className="text-xs font-bold text-primary">{t("Open current bag")}<ArrowRight className="ms-1 inline" size={12}/></Link>:null}</div></div>)}</div>}
    </section>
    <section className="mt-6 rounded-[26px] border border-border bg-card p-6">
      <h3 className="text-lg font-extrabold">{t("Account settings")}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{t("Choose your appearance and manage your TAPOUT account.")}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="flex items-center justify-between rounded-2xl border border-border p-4"><div><div className="text-sm font-bold">{t("Appearance")}</div><div className="mt-1 text-xs text-muted-foreground">{t("Switch between light and dark mode")}</div></div><ThemeToggle/></div>
          {user?.isAnonymous ? <Link href="/sign-up" className="flex items-center gap-3 rounded-2xl border border-border p-4 text-start hover:border-primary/50" data-testid="link-guest-create-account"><UserRound className="text-primary" size={18}/><span className="text-sm font-bold">{t("Create an account to keep this basket")}</span><ArrowRight className="ms-auto text-muted-foreground" size={15}/></Link> : <button onClick={()=>void signOut().then(()=>window.location.assign(basePath||'/'))} className="flex items-center gap-3 rounded-2xl border border-border p-4 text-start hover:border-primary/50" data-testid="button-sign-out"><LogOut className="text-primary" size={18}/><span className="text-sm font-bold">{t("Sign out")}</span><ArrowRight className="ms-auto text-muted-foreground" size={15}/></button>}
      </div>
    </section>
    <div className="mt-6 grid gap-3 sm:grid-cols-3">
      <Link href="/purchases" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 hover:border-primary/50" data-testid="link-profile-purchases"><ReceiptText className="text-primary" size={18}/><span className="text-sm font-bold">{t("Purchase history")}</span><ArrowRight className="ms-auto text-muted-foreground" size={15}/></Link>
      <Link href="/favorites" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 hover:border-primary/50" data-testid="link-profile-favorites"><Heart className="text-primary" size={18}/><span className="text-sm font-bold">{t("Saved items")}</span><ArrowRight className="ms-auto text-muted-foreground" size={15}/></Link>
      <Link href="/bags" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 hover:border-primary/50" data-testid="link-profile-bags"><ShoppingBag className="text-primary" size={18}/><span className="text-sm font-bold">{t("Shopping bags")}</span><ArrowRight className="ms-auto text-muted-foreground" size={15}/></Link>
    </div>
  </>;
}

function SignInPage() {return <AuthPage><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`}/></AuthPage>}
function SignUpPage() {return <AuthPage><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`}/></AuthPage>}
function AuthPage({children}: {children:ReactNode}) {
  const {t,language}=useLanguage();
  return <div className="grid min-h-[100dvh] bg-background lg:grid-cols-[1fr_1fr]">
    <div className="relative hidden overflow-hidden bg-[#102b4a] p-12 text-white lg:flex lg:flex-col lg:justify-between">
      <div className="auth-orbit auth-orbit-large"/>
      <div className="auth-orbit auth-orbit-small"/>
      <Brand inverse/>
      <div className="relative max-w-lg"><div className="mb-4 text-[10px] font-bold uppercase tracking-[.2em] text-cyan-300">{t("Shop. Pay. Go.")}</div><h1 className={`text-6xl font-extrabold leading-[1.02] ${language==='ar'?'tracking-normal':'tracking-[-.07em]'}`}>{language==='ar'?<>{t("The checkout")}<br/>{t("line is optional.")}</>:<>The checkout<br/>line is optional.</>}</h1><p className="mt-6 max-w-sm text-sm leading-6 text-blue-100/70">{t("Find participating shops, build your basket, and keep every order in one place.")}</p></div>
      <div className="font-mono text-[10px] tracking-[.16em] text-blue-100/50">TAPOUT / {t("SHOPPING, UNCOMPLICATED")}</div>
    </div>
    <div className="relative flex min-h-[100dvh] items-center justify-center px-4 py-10">
      <div className="absolute right-4 top-4 z-10 hidden items-center gap-2 lg:flex"><LanguageToggle/><ThemeToggle/></div>
      <div className="w-full max-w-[460px]">
        <div className="mb-8 flex items-center justify-between lg:hidden"><Brand/><div className="flex items-center gap-2"><LanguageToggle/><ThemeToggle/></div></div>
        <div className="mb-8 hidden lg:block"><div className="text-[10px] font-bold uppercase tracking-[.18em] text-primary">{t("Welcome to TAPOUT")}</div><h2 className="mt-2 text-2xl font-extrabold tracking-tight">{t("A faster way to shop.")}</h2></div>
        {children}
        <div className="mt-6 flex flex-col items-center gap-3">
          <Link href="/" className="inline-flex w-full max-w-[440px] items-center justify-center gap-2 rounded-full border border-border bg-card px-5 py-3 text-sm font-bold text-foreground transition hover:border-primary/50 hover:text-primary" data-testid="link-continue-as-guest">{t("Continue as a guest")}<ArrowRight size={15}/></Link>
          <div className="text-center text-xs text-muted-foreground">{t("By continuing, you agree to shop with clarity.")}</div>
        </div>
      </div>
    </div>
  </div>;
}

function SupabaseQueryCacheInvalidator() {
  const { user, isLoaded } = useUser();
  const client = useQueryClient();
  const previousUser = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!isLoaded) return;
    const currentUser = user?.id ?? null;
    if (previousUser.current !== undefined && previousUser.current !== currentUser) client.clear();
    previousUser.current = currentUser;
  }, [client, isLoaded, user?.id]);
  return null;
}

function WelcomeEntryPage({ onContinueGuest, guestError }: { onContinueGuest: () => void | Promise<void>; guestError?: string }) {
  const { t, language } = useLanguage();
  return (
    <div className="grid min-h-[100dvh] bg-background lg:grid-cols-[1.05fr_.95fr]">
      <div className="relative hidden overflow-hidden bg-[#102b4a] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="auth-orbit auth-orbit-large" />
        <div className="auth-orbit auth-orbit-small" />
        <Brand inverse />
        <div className="relative max-w-lg">
          <div className="mb-4 text-[10px] font-bold uppercase tracking-[.2em] text-cyan-300">
            {t("Shop. Pay. Go.")}
          </div>
          <h1
            className={`text-6xl font-extrabold leading-[1.04] ${language === "ar" ? "tracking-normal" : "tracking-[-.07em]"}`}
          >
            {language === "ar" ? (
              <>
                تسوّق محلي
                <br />
                <span className="text-cyan-300">بلا طوابير.</span>
              </>
            ) : (
              <>
                Shop Local
                <br />
                <span className="text-cyan-300">Without the Line.</span>
              </>
            )}
          </h1>
          <p className="mt-6 max-w-md text-sm leading-7 text-blue-100/75">
            {t(
              "Discover neighborhood shops for fashion, books, mugs, and groceries. Build a store-specific basket and keep every order and digital receipt in TAPOUT.",
            )}
          </p>
        </div>
        <div className="font-mono text-[10px] tracking-[.16em] text-blue-100/50">
          TAPOUT / {t("SHOPPING, UNCOMPLICATED")}
        </div>
      </div>

      <div className="relative flex min-h-[100dvh] flex-col items-center justify-center px-5 py-10 sm:px-8">
        <div className="absolute end-5 top-5 flex items-center gap-2">
          <LanguageToggle />
          <ThemeToggle />
        </div>

        <div className="w-full max-w-[440px]">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <Brand />
          </div>

          <div className="rounded-[30px] border border-border bg-card p-7 shadow-xl sm:p-9">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/15 bg-secondary/70 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.16em] text-primary">
              <span className="size-1.5 rounded-full bg-cyan-400" />
              {t("Welcome to TAPOUT")}
            </div>

            <h2 className="mt-5 text-3xl font-extrabold tracking-tight">
              {t("A faster way to shop.")}
            </h2>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              {t(
                "Choose how you want to start shopping. You can sign in, create an account, or browse and shop right away as a guest.",
              )}
            </p>

            {guestError && <p role="alert" className="mt-5 text-sm font-semibold text-red-600">{t(guestError)}</p>}
            <div className="mt-7 flex flex-col gap-3">
              <Link
                href="/sign-in"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-6 py-3.5 text-sm font-bold text-white shadow-md shadow-blue-700/15 transition hover:bg-blue-700"
                data-testid="button-welcome-sign-in"
              >
                {t("Sign In")}
                <ArrowRight size={15} />
              </Link>

              <Link
                href="/sign-up"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-border bg-background px-6 py-3.5 text-sm font-bold text-foreground transition hover:border-primary/50 hover:text-primary"
                data-testid="button-welcome-sign-up"
              >
                {t("Sign Up")}
              </Link>

              <button
                type="button"
                onClick={onContinueGuest}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-secondary px-6 py-3.5 text-sm font-bold text-secondary-foreground transition hover:bg-secondary/80"
                data-testid="button-welcome-continue-guest"
              >
                {t("Continue as a Guest")}
                <ArrowRight size={15} />
              </button>
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-muted-foreground">
            {t("By continuing, you agree to shop with clarity.")}
          </p>
          <p className="mt-3 text-center text-xs text-muted-foreground">
            <span>{t("Contact")}:</span>{" "}
            <a href="mailto:wahhabah@gmail.com" className="font-medium underline-offset-4 hover:text-primary hover:underline">
              wahhabah@gmail.com
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}

function HomeRoute() {
  const { isLoaded, isSignedIn } = useUser();
  const { continueAsGuest, isGuestMode } = useSupabaseAuth();
  const [guestError, setGuestError] = useState("");
  const handleContinueGuest = useCallback(async () => {
    setGuestError("");
    try {
      await continueAsGuest();
    } catch (error) {
      setGuestError(error instanceof Error ? error.message : "Guest shopping is unavailable right now.");
    }
  }, [continueAsGuest]);

  if (!isLoaded) {
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-background">
        <div className="h-10 w-10 animate-pulse rounded-2xl bg-primary/20" />
      </div>
    );
  }

  if (!isSignedIn && !isGuestMode) {
    return <WelcomeEntryPage onContinueGuest={handleContinueGuest} guestError={guestError} />;
  }

  return <HomePage />;
}

function BusinessDashboardRoute(){return <PageFrame><BusinessDashboardPage/></PageFrame>}
function BusinessAdminRoute(){return <PageFrame><BusinessAdminPage/></PageFrame>}
function SupabaseRoutes() {
  const [location]=useLocation();
  return <QueryClientProvider client={queryClient}>
      <SupabaseQueryCacheInvalidator/><div key={location} className="route-transition">
       <Switch>
         <Route path="/" component={HomeRoute}/><Route path="/stores" component={StoresPage}/><Route path="/stores/:storeId" component={StorePage}/><Route path="/products/:productId" component={ProductPage}/>
         <Route path="/scan" component={QRScannerPage}/><Route path="/bags" component={ShoppingBagsPage}/><Route path="/cart" component={CartPage}/>
         <Route path="/business/admin" component={BusinessAdminRoute}/><Route path="/business" component={BusinessDashboardRoute}/>
         <Route path="/verification/:orderId" component={ExitVerificationPage}/><Route path="/demo-checkout/:orderId" component={DemoCheckoutPage}/><Route path="/purchases/:orderId" component={PurchaseDetailPage}/><Route path="/purchases" component={PurchasesPage}/><Route path="/favorites" component={FavoritesPage}/><Route path="/profile" component={ProfilePage}/>
         <Route path="/sign-in/*?" component={SignInPage}/><Route path="/sign-up/*?" component={SignUpPage}/><Route component={NotFound}/>
       </Switch>
       </div><ChatbotWidget/>
  </QueryClientProvider>;
}
function App() { return <SupabaseAuthProvider><LanguageProvider><GuestStoreProvider><WouterRouter base={basePath}><SupabaseRoutes/></WouterRouter></GuestStoreProvider></LanguageProvider></SupabaseAuthProvider>; }
export default App;
