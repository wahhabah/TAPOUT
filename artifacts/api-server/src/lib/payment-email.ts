import { ReplitConnectors } from "@replit/connectors-sdk";

export type PaymentEmailDeliveryStatus =
  | "sent"
  | "test_recipient_restricted"
  | "failed";

export interface SendDemoPaymentLinkEmailInput {
  to: string;
  orderNumber: string;
  storeName: string;
  total: number;
  checkoutUrl: string;
}

const connectors = new ReplitConnectors();

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatKwd(amount: number): string {
  return `${Number(amount).toFixed(3)} KWD`;
}

export async function sendDemoPaymentLinkEmail(
  input: SendDemoPaymentLinkEmailInput,
  log?: { warn: (obj: Record<string, unknown>, msg: string) => void },
): Promise<PaymentEmailDeliveryStatus> {
  const from =
    process.env.RESEND_FROM_EMAIL?.trim() || "TAPOUT <onboarding@resend.dev>";
  const totalFormatted = formatKwd(input.total);
  const subject = `TAPOUT Payment Link — Order ${input.orderNumber}`;
  const safeOrderNumber = escapeHtml(input.orderNumber);
  const safeStoreName = escapeHtml(input.storeName);
  const safeTotal = escapeHtml(totalFormatted);
  const safeUrl = escapeHtml(input.checkoutUrl);

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f5f7fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#10233d;">
    <div style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;">
      <div style="font-size:12px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:#1d4ed8;">TAPOUT · Demo Checkout</div>
      <h1 style="margin:12px 0 8px;font-size:22px;line-height:1.3;">Your payment link is ready</h1>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#475569;">
        Order <strong>${safeOrderNumber}</strong> from <strong>${safeStoreName}</strong> (${safeTotal}) has been created.
      </p>
      <a href="${safeUrl}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:999px;">
        Open demo checkout
      </a>
      <p style="margin:18px 0 0;font-size:12px;line-height:1.6;color:#64748b;">
        Or copy this link:<br/>
        <a href="${safeUrl}" style="color:#1d4ed8;word-break:break-all;">${safeUrl}</a>
      </p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0;"/>
      <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">
        This is a TAPOUT university-project demo link. No real payment will be processed.
      </p>
    </div>
  </body>
</html>`;

  const text = [
    `TAPOUT — Demo Payment Link`,
    ``,
    `Order: ${input.orderNumber}`,
    `Store: ${input.storeName}`,
    `Total: ${totalFormatted}`,
    ``,
    `Open demo checkout: ${input.checkoutUrl}`,
    ``,
    `This is a TAPOUT university-project demo link. No real payment will be processed.`,
  ].join("\n");

  try {
    const response = await connectors.proxy("resend", "/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: input.to,
        subject,
        html,
        text,
      }),
    });

    if (response.ok) {
      return "sent";
    }

    const bodyText = await response.text().catch(() => "");
    const lower = bodyText.toLowerCase();
    const isTestRecipientRestricted =
      response.status === 403 &&
      (lower.includes("testing emails") ||
        lower.includes("own email address") ||
        lower.includes("verify a domain"));

    log?.warn(
      {
        status: response.status,
        restricted: isTestRecipientRestricted,
      },
      "Resend payment link email was not delivered",
    );

    return isTestRecipientRestricted ? "test_recipient_restricted" : "failed";
  } catch (error) {
    log?.warn(
      { errorName: error instanceof Error ? error.name : "unknown" },
      "Resend payment link email request failed",
    );
    return "failed";
  }
}
