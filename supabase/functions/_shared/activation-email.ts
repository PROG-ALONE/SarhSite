import nodemailer from "npm:nodemailer@7.0.13";
import { decryptActivationCode } from "./activation-code.ts";
import { buildActivationEmail } from "./activation-email-template.ts";
import { env, serviceClient } from "./supabase.ts";

type Service = ReturnType<typeof serviceClient>;
type DeliveryError = "email_unavailable" | "configuration" | "delivery_failed";

const products: Record<string, string> = {
  khizana: "خِزانة",
  dhura: "ذُرى",
  darb: "دَرْب",
  mihwer: "مِحوَر",
  myschool: "درجاتي",
};

function mailConfiguration() {
  const host = env("STORE_SMTP_HOST");
  const port = Number(env("STORE_SMTP_PORT"));
  const from = env("STORE_SMTP_FROM");
  const base = new URL(env("SARH_SITE_URL"));
  const local = Deno.env.get("STORE_SMTP_ALLOW_LOCAL_INSECURE") === "true" &&
    host === "inbucket" && base.protocol === "http:" &&
    ["127.0.0.1", "localhost"].includes(base.hostname);
  if (!Number.isInteger(port) || port < 1 || port > 65535 ||
      (!local && base.protocol !== "https:") || /[\r\n]/.test(from)) {
    throw new Error("Invalid email configuration");
  }
  const user = Deno.env.get("STORE_SMTP_USER");
  const pass = Deno.env.get("STORE_SMTP_PASSWORD");
  if (!local && (!user || !pass)) throw new Error("Missing SMTP credentials");
  return {
    from,
    base,
    transport: nodemailer.createTransport({
      host,
      port,
      secure: !local && port === 465,
      requireTLS: !local && port !== 465,
      auth: user && pass ? { user, pass } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    }),
  };
}

export async function processActivationEmail(service: Service, entitlementId: string | null = null) {
  const claim = await service.rpc("claim_store_activation_email", { p_entitlement_id: entitlementId });
  if (claim.error) throw new Error("Unable to claim activation email");
  const job = claim.data?.[0];
  if (!job) return "not_due" as const;
  let failure: DeliveryError | null = null;
  try {
    const result = await service.from("store_entitlements")
      .select("id,user_id,order_id,product_slug,status,activation_code_ciphertext,activation_code_iv,store_orders!inner(status,user_id)")
      .eq("id", job.entitlement_id).maybeSingle();
    if (result.error || !result.data) throw new Error("Unable to read entitlement");
    const entitlement = result.data;
    const order = Array.isArray(entitlement.store_orders) ? entitlement.store_orders[0] : entitlement.store_orders;
    if (!order || order.user_id !== entitlement.user_id || entitlement.status === "revoked" ||
        !["paid", "partially_refunded"].includes(order.status) || !products[entitlement.product_slug]) {
      failure = "delivery_failed";
    } else {
      const { data, error } = await service.auth.admin.getUserById(entitlement.user_id);
      if (error || !data.user?.email || !data.user.email_confirmed_at) {
        failure = "email_unavailable";
      } else {
        let config;
        try {
          config = mailConfiguration();
        } catch {
          failure = "configuration";
        }
        if (config) {
          const code = await decryptActivationCode(entitlement.activation_code_ciphertext, entitlement.activation_code_iv);
          const product = products[entitlement.product_slug];
          const guide = new URL(`products/${entitlement.product_slug}.html`, config.base.href.endsWith("/") ? config.base : `${config.base.href}/`);
          const account = new URL("account.html", config.base.href.endsWith("/") ? config.base : `${config.base.href}/`);
          const message = buildActivationEmail({
            product,
            orderId: entitlement.order_id,
            code,
            guideUrl: guide.href,
            accountUrl: account.href,
          });
          const result = await config.transport.sendMail({
            from: config.from,
            to: data.user.email,
            subject: message.subject,
            text: message.text,
            html: message.html,
          });
          if (!result.accepted.length) throw new Error("SMTP recipient not accepted");
        }
      }
    }
  } catch {
    failure = "delivery_failed";
  }
  const finished = await service.rpc("finish_store_activation_email", {
    p_entitlement_id: job.entitlement_id,
    p_lease_id: job.lease_id,
    p_sent: failure === null,
    p_error: failure,
  });
  if (finished.error || finished.data !== true) throw new Error("Unable to record activation email result");
  return failure === null ? "sent" as const : "failed" as const;
}

export async function processOrderActivationEmails(service: Service, orderId: string) {
  const { data, error } = await service.from("store_entitlements").select("id").eq("order_id", orderId);
  if (error) throw new Error("Unable to load order email jobs");
  for (const entitlement of data ?? []) {
    await processActivationEmail(service, entitlement.id);
  }
}
