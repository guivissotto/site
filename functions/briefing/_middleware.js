// Cloudflare Pages: protege tudo em /briefing com senha.
// A senha NÃO fica no código (repositório público): vem da variável
// BRIEFING_PASSWORD, configurada no painel do Cloudflare.
import { COOKIE, tokenFor, getCookie } from "../../lib/briefing-auth.js";

function page(error = false, next = "/briefing/") {
  const html = `<!DOCTYPE html>
<html lang="pt-BR"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Briefing — Vissotto Studio & Co</title>
<link rel="icon" href="/favicon.svg">
<link rel="stylesheet" href="/briefing/assets/briefing.css">
</head><body>
<header class="site gutter max-container">
  <div class="content gutter">
    <div class="logo"><a href="/">VISSOTTO STUDIO &amp; CO</a></div>
    <div class="right">ÁREA DO CLIENTE</div>
  </div>
</header>
<main class="gutter max-container">
  <section class="hero gate">
    <div class="kicker">Área do cliente</div>
    <h1>Briefing com<br>acesso restrito</h1>
    <form method="POST" class="gate-form">
      <input type="hidden" name="next" value="${next.replace(/"/g, "")}">
      <label for="pw">Digite a senha que você recebeu do studio.</label>
      <div class="gate-row">
        <input id="pw" name="password" type="password" autocomplete="current-password" autofocus required>
        <button type="submit">ENTRAR →</button>
      </div>
      ${error ? '<p class="gate-error">Senha incorreta. Tente novamente.</p>' : ""}
    </form>
  </section>
</main>
</body></html>`;
  return new Response(html, {
    status: error ? 401 : 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  if (url.pathname.startsWith("/briefing/assets/")) return next();

  const password = env.BRIEFING_PASSWORD;
  if (!password) return new Response("Briefing indisponível: senha ainda não configurada.", { status: 503 });
  const token = await tokenFor(password);

  if (getCookie(request, COOKIE) === token) {
    const res = await next();
    const r = new Response(res.body, res);
    r.headers.set("cache-control", "no-store");
    r.headers.set("x-robots-tag", "noindex, nofollow");
    return r;
  }

  if (request.method === "POST" && (request.headers.get("content-type") || "").includes("application/x-www-form-urlencoded")) {
    const form = await request.formData();
    const tried = String(form.get("password") || "");
    let dest = String(form.get("next") || "/briefing/");
    if (!dest.startsWith("/briefing")) dest = "/briefing/";
    if (tried === password) {
      return new Response(null, {
        status: 303,
        headers: {
          location: dest,
          "set-cookie": `${COOKIE}=${token}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`,
        },
      });
    }
    return page(true, dest);
  }
  return page(false, url.pathname);
}
