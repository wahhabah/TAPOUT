export type PaymentEmailDelivery =
  | "sent"
  | "test_recipient_restricted"
  | "failed";

export interface SavedPaymentLink {
  checkoutUrl: string;
  emailDelivery?: PaymentEmailDelivery;
}

const paymentLinkStoragePrefix = "tapout_payment_link_v3:";
const paymentLinkMaxAgeMs = 20 * 60 * 60 * 1000;

export function savePaymentLink(
  orderId: string,
  checkoutUrl: string,
  emailDelivery?: PaymentEmailDelivery,
): void {
  try {
    window.sessionStorage.setItem(
      `${paymentLinkStoragePrefix}${orderId}`,
      JSON.stringify({ checkoutUrl, emailDelivery, savedAt: Date.now() }),
    );
  } catch {
    // The receipt can still request a fresh link if session storage is unavailable.
  }
}

export function loadPaymentLink(orderId: string): SavedPaymentLink | null {
  try {
    const saved = window.sessionStorage.getItem(`${paymentLinkStoragePrefix}${orderId}`);
    if (!saved) return null;
    const parsed = JSON.parse(saved) as {
      checkoutUrl?: unknown;
      emailDelivery?: unknown;
      savedAt?: unknown;
    };
    if (
      typeof parsed.checkoutUrl !== "string" ||
      typeof parsed.savedAt !== "number" ||
      Date.now() - parsed.savedAt > paymentLinkMaxAgeMs
    ) {
      return null;
    }
    const delivery =
      parsed.emailDelivery === "sent" ||
      parsed.emailDelivery === "test_recipient_restricted" ||
      parsed.emailDelivery === "failed"
        ? parsed.emailDelivery
        : undefined;
    return { checkoutUrl: parsed.checkoutUrl, emailDelivery: delivery };
  } catch {
    return null;
  }
}
