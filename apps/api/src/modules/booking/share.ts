import { formatBRL, type PublicOrganization } from "@barber/shared";

/**
 * Link compartilhado da barbearia (`/s/:slug`, ADR-048). WhatsApp, Instagram e afins não rodam o
 * app (JavaScript), então leem a prévia (Open Graph) desta página; pessoas são levadas na hora
 * para a página de agendamento no app do cliente.
 */
const esc = (v: string) =>
  v.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

export function describeOrg(o: PublicOrganization): string {
  if (o.description?.trim()) return o.description.trim().slice(0, 200);
  const place = [o.district, o.city].filter(Boolean).join(", ");
  const prices = o.services.map((s) => s.priceCents);
  const from = prices.length
    ? ` A partir de ${formatBRL(Math.min(...prices))}.`
    : "";
  return `Agende seu horário online${place ? ` · ${place}` : ""}.${from}`;
}

/** Endereço do app do cliente. Fora de produção, se aponta para localhost, usa o host de quem pediu (celular na rede local). */
export function clientBase(
  configured: string,
  requestHostname: string,
  production: boolean,
): string {
  const url = new URL(configured);
  if (
    !production &&
    /^(localhost|127\.0\.0\.1)$/.test(url.hostname) &&
    requestHostname &&
    !/^(localhost|127\.0\.0\.1)$/.test(requestHostname)
  ) {
    url.hostname = requestHostname;
  }
  return url.toString().replace(/\/$/, "");
}

export function sharePage(p: {
  org: PublicOrganization;
  target: string;
  selfUrl: string;
}): string {
  const title = esc(p.org.name);
  const desc = esc(describeOrg(p.org));
  const target = esc(p.target);
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Agende seu horário</title>
<meta name="description" content="${desc}">
<meta property="og:type" content="website">
<meta property="og:locale" content="pt_BR">
<meta property="og:site_name" content="Barber">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${esc(p.selfUrl)}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<link rel="canonical" href="${target}">
<meta http-equiv="refresh" content="0;url=${target}">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#16181B;color:#EDE6D6;font:16px system-ui,sans-serif}a{color:#3DDC84}</style>
</head>
<body><p>Abrindo a agenda de <strong>${title}</strong>… <a href="${target}">Toque aqui se não abrir</a>.</p></body>
</html>`;
}

export function notFoundPage(): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Página não encontrada</title><meta name="robots" content="noindex"><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#16181B;color:#EDE6D6;font:16px system-ui,sans-serif}</style></head><body><p>Esta barbearia não está recebendo agendamentos online.</p></body></html>`;
}
