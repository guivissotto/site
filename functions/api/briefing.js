// Recebe os briefings enviados pelo site.
// - Só aceita envios de quem passou pela senha do briefing (cookie).
// - Guarda cada resposta no Cloudflare KV (binding BRIEFINGS), com o PDF.
// - Manda um e-mail com as respostas e o PDF anexado, via Resend
//   (variáveis RESEND_API_KEY e NOTIFY_EMAIL, configuradas no painel).
import { COOKIE, tokenFor, getCookie } from "../../lib/briefing-auth.js";

const SKIP = new Set(["form-name", "empresa_site", "pdf_do_briefing"]);

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
function label(k) {
  const t = k.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function b64(buf) {
  let s = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function onRequestPost({ request, env }) {
  const password = env.BRIEFING_PASSWORD;
  if (!password || getCookie(request, COOKIE) !== (await tokenFor(password))) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  let form;
  try { form = await request.formData(); } catch { return Response.json({ ok: false }, { status: 400 }); }
  if (form.get("empresa_site")) return Response.json({ ok: true }); // robô (honeypot)

  const formName = String(form.get("form-name") || "briefing");
  const fields = {};
  for (const [k, v] of form.entries()) {
    if (SKIP.has(k) || typeof v !== "string") continue;
    fields[k] = v.trim();
  }
  const marca = fields.nome_da_marca || "Sem nome";
  const pdf = form.get("pdf_do_briefing");
  const pdfBuf = pdf && typeof pdf !== "string" && pdf.size ? await pdf.arrayBuffer() : null;
  const pdfName = pdfBuf ? pdf.name : null;
  const when = new Date().toISOString();

  // 1) guarda (se o KV estiver ligado)
  if (env.BRIEFINGS) {
    const id = `${formName}/${when}-${marca.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`;
    await env.BRIEFINGS.put(id, JSON.stringify({ form: formName, when, fields, pdfName }), { metadata: { marca, when } });
    if (pdfBuf) await env.BRIEFINGS.put(id + "/pdf", pdfBuf);
  }

  // 2) avisa por e-mail (se o Resend estiver configurado)
  if (env.RESEND_API_KEY && env.NOTIFY_EMAIL) {
    const rows = Object.entries(fields)
      .filter(([, v]) => v)
      .map(([k, v]) => `<tr><td style="padding:10px 16px 10px 0;vertical-align:top;color:#808080;font-weight:600;white-space:nowrap">${esc(label(k))}</td><td style="padding:10px 0;white-space:pre-wrap">${esc(v)}</td></tr>`)
      .join("");
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#000">
      <div style="background:#000;color:#fff;padding:18px 24px;font-weight:700">VISSOTTO STUDIO &amp; CO — NOVO BRIEFING</div>
      <h1 style="font-size:28px;margin:28px 0 4px">${esc(marca)}</h1>
      <p style="color:#808080;margin:0 0 20px">${esc(formName)} · enviado por ${esc(fields.nome || "")} (${esc(fields.email || "")})</p>
      <table style="border-collapse:collapse">${rows}</table></div>`;
    const body = {
      from: env.NOTIFY_FROM || "Briefing Vissotto <onboarding@resend.dev>",
      to: [env.NOTIFY_EMAIL],
      subject: `Novo briefing: ${marca}`,
      html,
    };
    if (fields.email) body.reply_to = fields.email;
    if (pdfBuf) body.attachments = [{ filename: pdfName, content: b64(pdfBuf) }];
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok && !env.BRIEFINGS) {
      return Response.json({ ok: false, error: "email" }, { status: 502 });
    }
  }

  if (!env.BRIEFINGS && !(env.RESEND_API_KEY && env.NOTIFY_EMAIL)) {
    return Response.json({ ok: false, error: "storage not configured" }, { status: 503 });
  }
  return Response.json({ ok: true });
}
