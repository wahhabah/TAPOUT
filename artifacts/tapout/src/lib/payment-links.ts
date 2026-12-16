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

export function buildPaymentDraftUrl(email: string, checkoutUrl: string, orderNumber: string): string {
  const subject = `TAPOUT payment link for order ${orderNumber}`;
  const [localPart, domain] = email.split("@");
  const recipient = `${encodeURIComponent(localPart)}@${encodeURIComponent(domain)}`;
  const body = [
    `Here is the Stripe test payment link for TAPOUT order ${orderNumber}:`,
    checkoutUrl,
    "",
    "Stripe is in test mode. No real charge will be made.",
  ].join("\n");
  return `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
