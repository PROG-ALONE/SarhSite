export interface ActivationEmailInput {
  product: string;
  orderId: string;
  code: string;
  guideUrl: string;
  accountUrl: string;
}

export interface ActivationEmail {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildActivationEmail(input: ActivationEmailInput): ActivationEmail {
  const product = escapeHtml(input.product);
  const orderId = escapeHtml(input.orderId);
  const code = escapeHtml(input.code);
  const guideUrl = escapeHtml(input.guideUrl);
  const accountUrl = escapeHtml(input.accountUrl);
  const subject = `صَرح — كود تفعيل ${input.product}`;
  const text = [
    "مرحباً بك في صَرح،",
    "",
    `المنتج: ${input.product}`,
    `رقم الطلب: ${input.orderId}`,
    `كود التفعيل: ${input.code}`,
    "",
    "لتفعيل المنتج، افتح صفحة التعليمات وسجّل الدخول بالحساب الذي اشترى المنتج، ثم أدخل الكود:",
    input.guideUrl,
    "",
    `حسابك: ${input.accountUrl}`,
    "يرجى عدم مشاركة الكود مع الآخرين.",
  ].join("\n");
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef2f8;color:#14203a;font-family:'IBM Plex Sans Arabic',Tahoma,Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">كود تفعيل ${product} جاهز في حسابك.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f8;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 10px 30px rgba(20,32,58,.08)">
<tr><td style="background:linear-gradient(135deg,#1d2f55,#0f1a33);padding:28px 26px;color:#ffffff">
<div style="font-size:13px;letter-spacing:.08em;color:#c9a24b;font-weight:700">صَرح</div>
<h1 style="margin:8px 0 0;font-size:24px;line-height:1.4">كود تفعيل ${product}</h1>
<p style="margin:8px 0 0;color:#c8d3e6;font-size:14px">شكراً لشرائك. استخدم الكود أدناه لتفعيل المنتج على حسابك.</p>
</td></tr>
<tr><td style="padding:26px">
<p style="margin:0 0 14px;font-size:15px;line-height:1.9">مرحباً بك في صَرح،</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f8fc;border:1px solid #dce2ed;border-radius:14px;margin:0 0 18px">
<tr><td style="padding:14px 16px;font-size:14px;line-height:1.9">
<div><span style="color:#5b6376">المنتج:</span> <b>${product}</b></div>
<div><span style="color:#5b6376">رقم الطلب:</span> <span dir="ltr" style="font-family:monospace">${orderId}</span></div>
</td></tr>
<tr><td style="padding:0 16px 16px">
<div style="font-size:12px;color:#5b6376;margin-bottom:6px">كود التفعيل</div>
<div dir="ltr" style="background:#0f1a33;color:#f3d799;border-radius:10px;padding:14px;text-align:center;font-family:monospace;font-size:20px;letter-spacing:.12em;word-break:break-all">${code}</div>
</td></tr>
</table>
<p style="margin:0 0 14px;font-size:14px;line-height:1.9">افتح صفحة تعليمات المنتج، وسجّل الدخول بالحساب الذي اشترى المنتج، ثم أدخل الكود.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr>
<td style="padding-inline-end:8px"><a href="${guideUrl}" style="display:inline-block;background:#c9a24b;color:#0f1a33;text-decoration:none;font-weight:700;font-size:14px;padding:12px 18px;border-radius:10px">تعليمات التفعيل</a></td>
<td><a href="${accountUrl}" style="display:inline-block;background:#f2f5fa;color:#1d2f55;text-decoration:none;font-weight:700;font-size:14px;padding:12px 18px;border-radius:10px">حسابي في صَرح</a></td>
</tr></table>
<p style="margin:0;padding:12px 14px;background:#fff8e8;border-inline-start:4px solid #c9a24b;border-radius:8px;font-size:13px;line-height:1.8;color:#5b4a20">لا تشارك هذا الكود مع الآخرين. الترخيص مرتبط بحسابك وبجهاز نشط واحد لكل منتج.</p>
</td></tr>
<tr><td style="background:#f6f8fc;padding:16px 26px;color:#7a8498;font-size:12px;line-height:1.8">رسالة آلية من متجر صَرح حول طلبك. لا تُرسل كلمة المرور عبر البريد.</td></tr>
</table>
</td></tr></table>
</body></html>`;
  return { subject, text, html };
}
