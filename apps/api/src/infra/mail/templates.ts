import { z } from "zod";
import type { MailMessage } from "./types.js";

/**
 * Templates transacionais em pt-BR (P-22). Os dados chegam pelo outbox e são validados aqui:
 * um payload inválido é erro permanente (não adianta tentar de novo).
 */
const verifyEmail = z.object({ name: z.string(), url: z.url() });
const resetPassword = z.object({ name: z.string(), url: z.url() });

const teamInvite = z.object({
  name: z.string(),
  inviterName: z.string(),
  organizationName: z.string(),
  roleLabel: z.string(),
  url: z.url(),
  expiresDays: z.number().int().positive(),
});

export const emailJobSchema = z.discriminatedUnion("template", [
  z.object({ template: z.literal("team_invite"), to: z.email(), data: teamInvite }),
  z.object({ template: z.literal("verify_email"), to: z.email(), data: verifyEmail }),
  z.object({ template: z.literal("reset_password"), to: z.email(), data: resetPassword }),
]);
export type EmailJob = z.infer<typeof emailJobSchema>;

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/** Tema (ADR-037) adaptado ao e-mail: fundo creme, cartão branco, botão grafite com texto verde. */
function layout(appName: string, title: string, paragraphs: string[], cta: { label: string; url: string }): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px;line-height:1.5">${p}</p>`).join("");
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#e6dcc8;font-family:Arial,Helvetica,sans-serif;color:#15171c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:12px;padding:32px">
<tr><td><p style="margin:0 0 24px;font-size:14px;letter-spacing:.08em;text-transform:uppercase;color:#15171c;font-weight:bold">${escapeHtml(appName)}</p>
<h1 style="margin:0 0 16px;font-size:22px">${escapeHtml(title)}</h1>${body}
<p style="margin:24px 0"><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#15171c;color:#3be38b;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold">${escapeHtml(cta.label)}</a></p>
<p style="margin:0;font-size:12px;color:#5c5850;line-height:1.5">Se o botão não funcionar, copie e cole este endereço no navegador:<br>${escapeHtml(cta.url)}</p>
</td></tr></table></td></tr></table></body></html>`;
}

export function renderEmail(job: EmailJob, appName: string): MailMessage {
  const firstName = job.data.name.split(" ")[0] || job.data.name;
  switch (job.template) {
    case "team_invite": {
      const d = job.data;
      const subject = `${d.inviterName} convidou você para a equipe da ${d.organizationName}`;
      const lines = [
        `Olá, ${escapeHtml(firstName)}!`,
        `${escapeHtml(d.inviterName)} convidou você para entrar na equipe da <strong>${escapeHtml(d.organizationName)}</strong> como ${escapeHtml(d.roleLabel)}.`,
        `Use este e-mail (${escapeHtml(job.to)}) para entrar ou criar sua conta. O convite vale por ${d.expiresDays} dias e só pode ser usado uma vez.`,
        "Se você não esperava este convite, pode ignorar esta mensagem.",
      ];
      return {
        to: job.to,
        subject,
        html: layout(appName, "Convite para a equipe", lines, { label: "Aceitar convite", url: d.url }),
        text: `Olá, ${firstName}!\n\n${d.inviterName} convidou você para a equipe da ${d.organizationName} como ${d.roleLabel}.\nUse este e-mail (${job.to}) para entrar ou criar sua conta. Válido por ${d.expiresDays} dias, uso único:\n${d.url}\n\nSe você não esperava este convite, ignore esta mensagem.`,
      };
    }
    case "verify_email": {
      const subject = `Confirme seu e-mail no ${appName}`;
      const lines = [
        `Olá, ${escapeHtml(firstName)}!`,
        "Para ativar sua conta, confirme que este e-mail é seu. O link vale por 1 hora.",
        "Se você não criou uma conta, pode ignorar esta mensagem.",
      ];
      return {
        to: job.to,
        subject,
        html: layout(appName, "Confirme seu e-mail", lines, { label: "Confirmar e-mail", url: job.data.url }),
        text: `Olá, ${firstName}!\n\nPara ativar sua conta no ${appName}, confirme seu e-mail (link válido por 1 hora):\n${job.data.url}\n\nSe você não criou uma conta, ignore esta mensagem.`,
      };
    }
    case "reset_password": {
      const subject = `Redefinição de senha no ${appName}`;
      const lines = [
        `Olá, ${escapeHtml(firstName)}!`,
        "Recebemos um pedido para redefinir sua senha. O link vale por 1 hora e só pode ser usado uma vez.",
        "Se não foi você, ignore esta mensagem: sua senha continua a mesma.",
      ];
      return {
        to: job.to,
        subject,
        html: layout(appName, "Redefinir senha", lines, { label: "Criar nova senha", url: job.data.url }),
        text: `Olá, ${firstName}!\n\nPara criar uma nova senha no ${appName}, use o link abaixo (válido por 1 hora, uso único):\n${job.data.url}\n\nSe não foi você, ignore esta mensagem.`,
      };
    }
  }
}
