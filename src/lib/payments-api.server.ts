// Server-side HTTP route handler for Free City Top-Up & VIP Payments (Paystack + Google Pay).
// Mounted inside src/server.ts before SSR handling.
import * as firebaseAdmin from "./firebase-admin.server";
import { isServerAuthorizedAdmin, verifyFirebaseIdToken } from "./firebase-admin.server";
import {
  assignAdminDeliveryOrder,
  getAdminPaystackSettings,
  getMemberVipStatus,
  getPublicPaymentConfig,
  getReceiptForMemberOrAdmin,
  initiatePaystackTopUp,
  listAdminDeliveryOrders,
  listAdminTopUpAuditLogs,
  listMemberDeliveryOrdersAndReceipts,
  listMemberPaymentTransactionsServer,
  processPaystackWebhook,
  resendReceiptForOrder,
  resolvePaystackCallbackTarget,
  testAdminPaystackConnection,
  updateAdminOrderStatus,
  updateAdminPaystackSettings,
  verifyPaystackTransaction,
} from "./paystack.server";
import { generateReceiptPdfBuffer } from "./receipts.server";
import type { OrderDeliveryStatus } from "./topup-system";

function isDesignatedTechnicalOperator(user: {
  uid: string;
  email: string;
  emailVerified: boolean;
}): boolean {
  try {
    if (typeof firebaseAdmin.isServerDesignatedOwner === "function") {
      return firebaseAdmin.isServerDesignatedOwner(user);
    }
  } catch {
    // Fall back when partial test mocks omit isServerDesignatedOwner.
  }
  const expectedUid = (process.env["FREE_CITY_OWNER_UID"] ?? "").trim();
  const expectedEmail = (process.env["FREE_CITY_OWNER_EMAIL"] ?? "freecity354@gmail.com")
    .trim()
    .toLowerCase();
  return (
    user.emailVerified &&
    user.email.trim().toLowerCase() === expectedEmail &&
    (!expectedUid || user.uid.trim() === expectedUid)
  );
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function extractBearerToken(authorizationHeader: string | null): string | null {
  if (!authorizationHeader || !authorizationHeader.startsWith("Bearer ")) return null;
  const token = authorizationHeader.slice("Bearer ".length).trim();
  return token || null;
}

function resolveRequestOrigin(request: Request, url: URL): string {
  const fwdHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const fwdProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  if (fwdHost && /^[a-zA-Z0-9.:-]+$/.test(fwdHost)) {
    return `${fwdProto === "http" ? "http" : "https"}://${fwdHost}`;
  }
  const host = request.headers.get("host")?.trim();
  if (host && /^[a-zA-Z0-9.:-]+$/.test(host)) {
    const proto = host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https";
    return `${proto}://${host}`;
  }
  return url.origin;
}

export async function handlePaymentsApiRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (!path.startsWith("/api/payments")) {
    return null;
  }

  try {
    // Unified Paystack browser redirect Callback URL: routes FC Top-Up vs VIP Titans cleanly.
    // Must stay before Firebase Bearer auth because Paystack redirects the browser via GET.
    if (path === "/api/payments/callback" && request.method === "GET") {
      const ref = (
        url.searchParams.get("reference") ||
        url.searchParams.get("trxref") ||
        ""
      ).trim();
      const targetPath = await resolvePaystackCallbackTarget(ref);
      const nextParams = new URLSearchParams();
      if (ref) nextParams.set("reference", ref);
      const statusParam = url.searchParams.get("status")?.trim();
      if (statusParam) nextParams.set("status", statusParam);
      const qs = nextParams.toString();
      const location = qs ? `${targetPath}?${qs}` : targetPath;
      return new Response(null, {
        status: 302,
        headers: {
          location,
          "cache-control": "no-store",
        },
      });
    }

    // Paystack webhooks are authenticated strictly by HMAC-SHA512 over raw request bytes,
    // NOT Firebase user bearer tokens.
    if (path === "/api/payments/webhook/paystack" && request.method === "POST") {
      const rawBody = Buffer.from(await request.arrayBuffer());
      const signature = request.headers.get("x-paystack-signature");
      const result = await processPaystackWebhook({
        rawBody,
        signatureHeader: signature,
      });
      if (!result.ok) {
        return jsonResponse({ error: result.message }, result.status);
      }
      return jsonResponse({
        ok: true,
        deduplicated: result.deduplicated,
        event: result.event,
        ...(result.reference ? { reference: result.reference } : {}),
      });
    }

    const authHeader = request.headers.get("authorization");
    const userIdToken = extractBearerToken(authHeader);
    const user = await verifyFirebaseIdToken(authHeader);
    if (!user) {
      return jsonResponse({ error: "Please sign in with a verified Google account first." }, 401);
    }

    const requestOrigin = resolveRequestOrigin(request, url);

    if (path === "/api/payments/config" && request.method === "GET") {
      const config = await getPublicPaymentConfig(requestOrigin);
      return jsonResponse(config);
    }

    if (path === "/api/payments/vip-status" && request.method === "GET") {
      const vipStatus = await getMemberVipStatus(user.uid, userIdToken);
      return jsonResponse(vipStatus);
    }

    if (path === "/api/payments/transactions" && request.method === "GET") {
      const transactions = await listMemberPaymentTransactionsServer(user.uid, userIdToken);
      return jsonResponse({ ok: true, transactions });
    }

    if (path === "/api/payments/initiate" && request.method === "POST") {
      const body = await readJsonBody(request);
      const packageId = typeof body?.["packageId"] === "string" ? body["packageId"].trim() : "";
      const playerIdentifier =
        typeof body?.["playerIdentifier"] === "string" ? body["playerIdentifier"] : "";
      const paymentMethod =
        typeof body?.["paymentMethod"] === "string" ? body["paymentMethod"].trim() : "";
      const clientOrigin =
        typeof body?.["origin"] === "string" && body["origin"].trim()
          ? body["origin"].trim()
          : requestOrigin;

      if (!packageId || !paymentMethod) {
        return jsonResponse({ error: "Missing packageId or paymentMethod." }, 400);
      }

      const result = await initiatePaystackTopUp({
        user,
        packageId,
        playerIdentifier,
        paymentMethod,
        origin: clientOrigin,
        userIdToken,
      });
      if (!result.ok) {
        return jsonResponse({ error: result.message }, result.status);
      }

      return jsonResponse({
        ok: true,
        reference: result.reference,
        accessCode: result.accessCode,
        authorizationUrl: result.authorizationUrl,
        callbackUrl: result.callbackUrl,
        publicKey: result.publicKey,
        isTestMode: result.isTestMode,
        transaction: result.transaction,
      });
    }

    if (path === "/api/payments/verify" && request.method === "POST") {
      const body = await readJsonBody(request);
      const reference = typeof body?.["reference"] === "string" ? body["reference"].trim() : "";
      if (!reference) {
        return jsonResponse({ error: "Missing transaction reference to verify." }, 400);
      }

      const result = await verifyPaystackTransaction({
        reference,
        expectedUserId: user.uid,
        expectedUserEmail: user.email,
        userIdToken,
      });
      if (!result.ok) {
        return jsonResponse({ error: result.message }, result.status);
      }

      return jsonResponse({
        ok: true,
        idempotent: result.idempotent,
        transaction: result.transaction,
        ...(result.receipt ? { receipt: result.receipt } : {}),
        ...(result.order ? { order: result.order } : {}),
      });
    }

    if (path === "/api/payments/orders" && request.method === "GET") {
      const data = await listMemberDeliveryOrdersAndReceipts(user.uid, userIdToken);
      return jsonResponse({ ok: true, orders: data.orders, receipts: data.receipts });
    }

    const receiptPdfMatch = path.match(/^\/api\/payments\/receipts\/([a-zA-Z0-9_-]{6,100})\/pdf$/);
    if (receiptPdfMatch && request.method === "GET") {
      const reference = receiptPdfMatch[1]!;
      const isAdmin = await isServerAuthorizedAdmin(user);
      const found = await getReceiptForMemberOrAdmin({
        reference,
        userId: user.uid,
        isAdmin,
        userIdToken,
      });
      if (!found.ok) {
        return jsonResponse({ error: found.message }, found.status);
      }
      const pdfBuffer = generateReceiptPdfBuffer(found.receipt);
      const safeFileRef = found.receipt.paymentReference.replace(/[^a-zA-Z0-9_-]/g, "");
      return new Response(new Uint8Array(pdfBuffer), {
        status: 200,
        headers: {
          "content-type": "application/pdf",
          "content-disposition": `attachment; filename="FreeCity-Receipt-${safeFileRef}.pdf"`,
          "cache-control": "no-store",
        },
      });
    }

    const receiptMatch = path.match(/^\/api\/payments\/receipts\/([a-zA-Z0-9_-]{6,100})$/);
    if (receiptMatch && request.method === "GET") {
      const reference = receiptMatch[1]!;
      const isAdmin = await isServerAuthorizedAdmin(user);
      const found = await getReceiptForMemberOrAdmin({
        reference,
        userId: user.uid,
        isAdmin,
        userIdToken,
      });
      if (!found.ok) {
        return jsonResponse({ error: found.message }, found.status);
      }
      return jsonResponse({ ok: true, receipt: found.receipt });
    }

    if (path.startsWith("/api/payments/admin")) {
      if (!(await isServerAuthorizedAdmin(user))) {
        return jsonResponse(
          { error: "Administrator access is required for Paystack & order administration." },
          403,
        );
      }

      if (path === "/api/payments/admin/settings" && request.method === "GET") {
        if (!isDesignatedTechnicalOperator(user)) {
          return jsonResponse(
            { error: "Payment gateway configuration is restricted to the technical operator." },
            403,
          );
        }
        const settings = await getAdminPaystackSettings(requestOrigin);
        return jsonResponse(settings);
      }

      if (
        path === "/api/payments/admin/settings" &&
        (request.method === "POST" || request.method === "PUT")
      ) {
        if (!isDesignatedTechnicalOperator(user)) {
          return jsonResponse(
            { error: "Payment gateway configuration is restricted to the technical operator." },
            403,
          );
        }
        const body = await readJsonBody(request);
        if (!body) {
          return jsonResponse({ error: "Invalid JSON Paystack settings payload." }, 400);
        }
        const updated = await updateAdminPaystackSettings(body, user.uid, requestOrigin);
        if (!updated.ok) {
          return jsonResponse({ error: updated.message }, updated.status);
        }
        return jsonResponse(updated.settings);
      }

      if (path === "/api/payments/admin/test" && request.method === "POST") {
        if (!isDesignatedTechnicalOperator(user)) {
          return jsonResponse(
            { error: "Payment gateway diagnostics are restricted to the technical operator." },
            403,
          );
        }
        const probe = await testAdminPaystackConnection();
        return jsonResponse(probe, probe.ok ? 200 : probe.status);
      }

      if (path === "/api/payments/admin/orders" && request.method === "GET") {
        const search = url.searchParams.get("search") ?? "";
        const status = url.searchParams.get("status") ?? "";
        const overdueOnly = url.searchParams.get("overdueOnly") === "1";
        const data = await listAdminDeliveryOrders({ search, status, overdueOnly });
        return jsonResponse({ ok: true, ...data });
      }

      if (path === "/api/payments/admin/audit-logs" && request.method === "GET") {
        const limitRaw = Number(url.searchParams.get("limit") ?? "60");
        const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, limitRaw), 150) : 60;
        const logs = await listAdminTopUpAuditLogs(limit);
        return jsonResponse({ ok: true, logs });
      }

      const assignMatch = path.match(
        /^\/api\/payments\/admin\/orders\/([a-zA-Z0-9_-]{6,120})\/assign$/,
      );
      if (assignMatch && request.method === "POST") {
        const body = await readJsonBody(request);
        const result = await assignAdminDeliveryOrder({
          orderId: assignMatch[1]!,
          adminUid: user.uid,
          adminEmail: user.email,
          ...(typeof body?.["assigneeUid"] === "string"
            ? { assigneeUid: body["assigneeUid"] }
            : {}),
          ...(typeof body?.["assigneeEmail"] === "string"
            ? { assigneeEmail: body["assigneeEmail"] }
            : {}),
        });
        if (!result.ok) {
          return jsonResponse({ error: result.message }, result.status);
        }
        return jsonResponse({ ok: true, order: result.order });
      }

      const statusMatch = path.match(
        /^\/api\/payments\/admin\/orders\/([a-zA-Z0-9_-]{6,120})\/status$/,
      );
      if (statusMatch && request.method === "POST") {
        const body = await readJsonBody(request);
        const nextStatus =
          typeof body?.["deliveryStatus"] === "string" ? body["deliveryStatus"].trim() : "";
        const allowedStatuses: OrderDeliveryStatus[] = [
          "Awaiting Delivery",
          "Processing",
          "Delivered",
          "Failed",
          "Refunded",
        ];
        if (!allowedStatuses.includes(nextStatus as OrderDeliveryStatus)) {
          return jsonResponse({ error: "Invalid deliveryStatus value." }, 400);
        }

        const result = await updateAdminOrderStatus({
          orderId: statusMatch[1]!,
          nextStatus: nextStatus as OrderDeliveryStatus,
          adminUid: user.uid,
          adminEmail: user.email,
          ...(typeof body?.["deliveryEvidence"] === "string"
            ? { deliveryEvidence: body["deliveryEvidence"] }
            : {}),
          ...(typeof body?.["adminNotes"] === "string" ? { adminNotes: body["adminNotes"] } : {}),
          ...(typeof body?.["reason"] === "string" ? { reason: body["reason"] } : {}),
        });
        if (!result.ok) {
          return jsonResponse({ error: result.message }, result.status);
        }
        return jsonResponse({
          ok: true,
          order: result.order,
          ...(result.receipt ? { receipt: result.receipt } : {}),
          ...(result.deliveryDmStatus ? { deliveryDmStatus: result.deliveryDmStatus } : {}),
        });
      }

      const resendMatch = path.match(
        /^\/api\/payments\/admin\/orders\/([a-zA-Z0-9_-]{6,120})\/resend-receipt$/,
      );
      if (resendMatch && request.method === "POST") {
        const body = await readJsonBody(request);
        const channelRaw = typeof body?.["channel"] === "string" ? body["channel"].trim() : "both";
        const channel: "email" | "discord_dm" | "both" =
          channelRaw === "email" || channelRaw === "discord_dm" ? channelRaw : "both";
        const result = await resendReceiptForOrder({
          orderId: resendMatch[1]!,
          channel,
          adminUid: user.uid,
          adminEmail: user.email,
        });
        if (!result.ok) {
          return jsonResponse({ error: result.message }, result.status);
        }
        return jsonResponse({ ok: true, receipt: result.receipt });
      }
    }

    return jsonResponse({ error: "Not found." }, 404);
  } catch (err) {
    console.error("Payments API error:", err);
    return jsonResponse({ error: "Payment request could not be completed right now." }, 500);
  }
}
