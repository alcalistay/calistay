"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, LogOut, Wallet } from "lucide-react";
import { useAdminAuth } from "@/components/admin/admin-auth-provider";
import { PaymentTracker } from "@/components/admin/payment-tracker";
import { Wordmark } from "@/components/site/wordmark";

export default function AdminPaymentPage() {
  const router = useRouter();
  const { user, loading, configured, logout } = useAdminAuth();

  useEffect(() => {
    if (!loading && configured && !user) router.replace("/admin/login");
  }, [loading, configured, user, router]);

  if (!configured) {
    return (
      <main className="flex min-h-screen items-center justify-center px-5">
        <div className="max-w-md rounded-xl border border-destructive/30 bg-card p-8 text-center shadow-lg">
          <h1 className="text-lg font-semibold text-card-foreground">
            Firebase Yapılandırılmamış
          </h1>
          <p className="mt-3 text-[13.5px] leading-relaxed text-muted-foreground">
            Panelin çalışması için proje kökündeki{" "}
            <code className="text-foreground">.env.local</code> dosyasının
            Firebase anahtarlarını içerdiğinden emin olun.
          </p>
        </div>
      </main>
    );
  }

  if (loading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-accent" />
          <span className="text-[13px] text-muted-foreground">
            Ödeme takibi yükleniyor…
          </span>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b border-border/80 bg-background/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-2 px-3 sm:h-16 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <Link
              href="/admin"
              className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-white/[0.03] text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground"
              aria-label="Panele dön"
            >
              <ArrowLeft className="size-4" />
            </Link>
            <Wordmark size={24} showText={false} />
            <div className="flex min-w-0 items-center gap-2">
              <Wallet className="hidden size-4 shrink-0 text-accent sm:block" />
              <span className="truncate text-[14px] font-bold text-foreground sm:text-[15px]">
                Ödeme Takibi
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/admin"
              className="hidden h-9 items-center rounded-lg border border-border bg-white/[0.03] px-3 text-[12.5px] font-medium text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground sm:inline-flex"
            >
              Panele dön
            </Link>
            <button
              type="button"
              onClick={async () => {
                await logout();
                router.replace("/admin/login");
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-white/[0.03] px-3 text-[12.5px] text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive"
            >
              <LogOut className="size-3.5" />
              <span>Çıkış</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-6 sm:py-6">
        <PaymentTracker />
      </main>
    </div>
  );
}
