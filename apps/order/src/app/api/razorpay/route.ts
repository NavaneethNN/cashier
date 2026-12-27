import { UserError } from "@kg/core/action";
import { handleRazorpayWebhook } from "@kg/qr/online-payments";

/*
 * Razorpay webhook (Admin → Payments shows this address): makes a paid QR order when the guest's
 * browser closed before it came back from Checkout. The body is checked with the webhook secret.
 */
export async function POST(request: Request): Promise<Response> {
  const body = await request.text();
  const signature = request.headers.get("x-razorpay-signature") ?? "";
  if (!signature || body.length > 200_000) return new Response("Bad request", { status: 400 });
  try {
    const handled = await handleRazorpayWebhook(body, signature);
    return Response.json({ ok: true, handled });
  } catch (error) {
    if (error instanceof UserError) return new Response("Bad signature", { status: 401 });
    console.error("[qr] Razorpay webhook failed", error instanceof Error ? error.message : "");
    // Razorpay retries on any non-2xx, so a passing database error gets another go.
    return new Response("Error", { status: 500 });
  }
}
