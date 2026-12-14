import { AlertCircle, ArrowRight } from "lucide-react";
import { Link } from "wouter";
import { useLanguage } from "@/lib/i18n";

export default function NotFound() {
  const { t } = useLanguage();
  return (
    <main className="grid min-h-[100dvh] place-items-center overflow-hidden bg-background px-5 py-12">
      <section className="relative w-full max-w-2xl overflow-hidden rounded-[32px] border border-border bg-card p-7 shadow-[0_24px_80px_rgba(24,54,101,.08)] sm:p-12">
        <div aria-hidden="true" className="pointer-events-none absolute -end-16 -top-20 size-64 rounded-full border border-primary/10"/>
        <div aria-hidden="true" className="pointer-events-none absolute -end-2 -top-6 size-36 rounded-full border border-cyan-500/20"/>
        <div className="relative">
          <Link href="/" className="mb-12 inline-flex items-center gap-2.5" data-testid="link-not-found-home">
            <span className="tapout-mark" aria-hidden="true"/>
            <span className="text-[17px] font-extrabold tracking-[-.06em]">TAPOUT<span className="ml-1 text-primary">.</span></span>
          </Link>
          <div className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[.2em] text-primary"><AlertCircle size={14}/>{t("Page not found")}</div>
          <div className="mt-3 font-mono text-6xl font-bold tracking-[-.08em] text-foreground/90 sm:text-8xl">404</div>
          <h1 className="mt-4 max-w-lg text-2xl font-extrabold tracking-tight sm:text-3xl">{t("This page took a wrong turn.")}</h1>
          <p className="mt-3 max-w-md text-sm leading-6 text-muted-foreground">{t("The address may have changed, or the page is no longer here. Let’s get you back to the shops.")}</p>
          <Link href="/stores" className="mt-7 inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white transition hover:bg-blue-700" data-testid="link-not-found-stores">{t("Browse stores")}<ArrowRight size={15}/></Link>
        </div>
      </section>
    </main>
  );
}
