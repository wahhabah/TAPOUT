const paymentLinkStoragePrefix = "tapout_payment_link_v1:";
const paymentLinkMaxAgeMs = 20 * 60 * 60 * 1000;

export function savePaymentLink(orderId: string, checkoutUrl: string): void {
  try {
    window.sessionStorage.setItem(
      `${paymentLinkStoragePrefix}${orderId}`,
      JSON.stringify({ checkoutUrl, savedAt: Date.now() }),
    );
  } catch {
    // The receipt can still request a fresh link if session storage is unavailable.
  }
}

export function loadPaymentLink(orderId: string): string | null {
  try {
    const saved = window.sessionStorage.getItem(`${paymentLinkStoragePrefix}${orderId}`);
    if (!saved) return null;
    const parsed = JSON.parse(saved) as { checkoutUrl?: unknown; savedAt?: unknown };
    if (
      typeof parsed.checkoutUrl !== "string" ||
      typeof parsed.savedAt !== "number" ||
      Date.now() - parsed.savedAt > paymentLinkMaxAgeMs
    ) {
      return null;
    }
    return parsed.checkoutUrl;
  } catch {
    return null;
  }
}

