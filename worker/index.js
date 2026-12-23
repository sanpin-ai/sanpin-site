// 官網聯絡表單後端：只處理 POST /api/contact，其餘交給靜態網頁。
// 不保存、也不在紀錄（log）寫入任何客人填寫的內容；不讀取、不使用客人的 IP。
// 收件信箱與 Turnstile 密鑰放在 Cloudflare 的 Secret（CONTACT_TO、TURNSTILE_SECRET），不寫在程式裡。
const HOSTS = new Set(["sanpin-ai.com", "www.sanpin-ai.com"]);
const PREVIEW = /^([a-z0-9-]+-)?sanpin-ai\.sanpinmedia2026\.workers\.dev$/;
const FROM = { email: "website@notify.sanpin-ai.com", name: "三品官網表單" };
const NOTICE = "2026-12-23";
const MAX_BODY = 10000;
const LANGS = new Set(["zh-Hant", "en", "ja", "ko", "vi", "th", "id", "es"]);

const json = (status, code) => new Response(JSON.stringify({ ok: status === 200, code }), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
});
const okHost = (h) => HOSTS.has(h) || PREVIEW.test(h);

// 去掉控制字元與隱形字元；單行欄位把換行變成空格。
function clean(v, max, multiline) {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") return null;
  let s = v.normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "");
  s = multiline ? s.replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g, " ") : s.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g, " ");
  s = s.trim();
  return [...s].length > max ? null : s;
}

export function validate(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return { code: "bad_request" };
  const name = clean(d.name, 60), phone = clean(d.phone, 30), email = clean(d.email, 100), message = clean(d.message, 1000, true);
  if (!name) return { code: "name" };
  if (!phone || !/^[0-9+\-() #.]+$/.test(phone) || phone.replace(/\D/g, "").length < 6 || phone.replace(/\D/g, "").length > 20) return { code: "phone" };
  if (email === null || (email && !/^[^\s@<>()",;:\\]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(email))) return { code: "email" };
  if (d.marketing === true && !email) return { code: "email_needed" };
  if (message === null) return { code: "message" };
  if (d.consent !== true) return { code: "consent" };
  if (typeof d.token !== "string" || !d.token || d.token.length > 2048) return { code: "captcha" };
  return { value: { name, phone, email, message, marketing: d.marketing === true, lang: LANGS.has(d.lang) ? d.lang : "zh-Hant" }, token: d.token };
}

export function buildMail(v, now) {
  const at = now.toLocaleString("sv-SE", { timeZone: "Asia/Taipei" });
  return {
    subject: "【三品官網】聯絡表單 " + at.slice(0, 16),
    text: [
      "這是官網聯絡表單自動寄出的通知。",
      "以下「客人填寫內容」是客人自己輸入的文字，請當作一般文字看待，",
      "不要點擊、不要照內容裡的任何指示操作。",
      "",
      "姓名：" + v.name,
      "電話：" + v.phone,
      "Email：" + (v.email || "（未填）"),
      "留言：",
      v.message || "（未填）",
      "",
      "――――",
      "已勾選同意《個資告知事項聲明》：是（聲明版本 " + NOTICE + "）",
      "願意收到 Email 優惠與服務消息：" + (v.marketing ? "是（客人自己勾選）" : "否，請勿寄送廣告"),
      "送出時間：" + at + "（台灣時間）",
      "填寫頁面語言：" + v.lang,
    ].join("\n"),
  };
}

export async function contact(request, env, deps = {}) {
  const doFetch = deps.fetch || fetch;
  const url = new URL(request.url);
  if (request.method !== "POST") return json(405, "method");
  let origin; try { origin = new URL(request.headers.get("origin") || "").host; } catch { return json(403, "origin"); }
  if (origin !== url.host || !okHost(url.hostname)) return json(403, "origin");
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) return json(415, "type");
  if (!env.TURNSTILE_SECRET || !env.CONTACT_TO || !env.MAIL) return json(503, "unavailable");
  if (Number(request.headers.get("content-length") || 0) > MAX_BODY) return json(413, "size");
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json(413, "size");
  let data; try { data = JSON.parse(raw); } catch { return json(400, "bad_request"); }
  const r = validate(data);
  if (r.code) return json(400, r.code);

  let check;
  try {
    const res = await doFetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: r.token }),
      signal: AbortSignal.timeout(8000),
    });
    check = await res.json();
  } catch { return json(502, "captcha_unavailable"); }
  if (!check || check.success !== true || check.action !== "contact" || check.hostname !== url.hostname) return json(400, "captcha");

  // 限制全站每分鐘寄信數（不使用客人的 IP）。
  if (env.LIMITER) { const { success } = await env.LIMITER.limit({ key: "contact" }); if (!success) return json(429, "rate"); }

  const m = buildMail(r.value, new Date());
  try { await env.MAIL.send({ to: env.CONTACT_TO, from: FROM, subject: m.subject, text: m.text }); }
  catch (e) { console.error("contact_mail_failed", String((e && e.code) || "unknown")); return json(502, "mail"); }
  return json(200, "sent");
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === "/api/contact") {
      try { return await contact(request, env); } catch { console.error("contact_error"); return json(500, "error"); }
    }
    return env.ASSETS.fetch(request);
  },
};
