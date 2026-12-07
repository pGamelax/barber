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

/** Agendamento do cliente (ADR-049): instantâneo dos dados no momento da mudança. */
const appointment = z.object({
  name: z.string(),
  organizationName: z.string(),
  slug: z.string(),
  when: z.string(),
  barberName: z.string(),
  services: z.array(z.string()).min(1),
  totalCents: z.number().int().nonnegative(),
  address: z.string().nullable(),
  phone: z.string().nullable(),
  cancelUntil: z.string().nullable(),
});
const appointmentReminder = appointment.extend({
  hoursBefore: z.union([z.literal(24), z.literal(2)]),
});
const appointmentCancelled = appointment.extend({
  by: z.enum(["customer", "barbershop"]),
  reason: z.string().nullable(),
});

export const emailJobSchema = z.discriminatedUnion("template", [
  z.object({
    template: z.literal("appointment_received"),
    to: z.email(),
    data: appointment,
  }),
  z.object({
    template: z.literal("appointment_confirmed"),
    to: z.email(),
    data: appointment,
  }),
  z.object({
    template: z.literal("appointment_rescheduled"),
    to: z.email(),
    data: appointment.extend({ previousWhen: z.string().nullable() }),
  }),
  z.object({
    template: z.literal("appointment_cancelled"),
    to: z.email(),
    data: appointmentCancelled,
  }),
  z.object({
    template: z.literal("appointment_reminder"),
    to: z.email(),
    data: appointmentReminder,
  }),
  z.object({
    template: z.literal("team_invite"),
    to: z.email(),
    data: teamInvite,
  }),
  z.object({
    template: z.literal("verify_email"),
    to: z.email(),
    data: verifyEmail,
  }),
  z.object({
    template: z.literal("reset_password"),
    to: z.email(),
    data: resetPassword,
  }),
]);
export type EmailJob = z.infer<typeof emailJobSchema>;

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] ?? c,
  );

/** Tema (ADR-037) adaptado ao e-mail: fundo creme, cartão branco, botão grafite com texto verde. */
function layout(
  appName: string,
  title: string,
  paragraphs: string[],
  cta: { label: string; url: string },
  details = "",
): string {
  const body =
    paragraphs
      .map((p) => `<p style="margin:0 0 16px;line-height:1.5">${p}</p>`)
      .join("") + details;
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#e6dcc8;font-family:Arial,Helvetica,sans-serif;color:#15171c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:12px;padding:32px">
<tr><td><p style="margin:0 0 24px;font-size:14px;letter-spacing:.08em;text-transform:uppercase;color:#15171c;font-weight:bold">${escapeHtml(appName)}</p>
<h1 style="margin:0 0 16px;font-size:22px">${escapeHtml(title)}</h1>${body}
<p style="margin:24px 0"><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#15171c;color:#3be38b;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold">${escapeHtml(cta.label)}</a></p>
<p style="margin:0;font-size:12px;color:#5c5850;line-height:1.5">Se o botão não funcionar, copie e cole este endereço no navegador:<br>${escapeHtml(cta.url)}</p>
</td></tr></table></td></tr></table></body></html>`;
}

const brl = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

type Appt = z.infer<typeof appointment>;
function apptRows(d: Appt): [string, string][] {
  return [
    ["Quando", d.when],
    ["Profissional", d.barberName],
    [d.services.length > 1 ? "Serviços" : "Serviço", d.services.join(" + ")],
    ["Total", `${brl(d.totalCents)} (pagamento na barbearia)`],
    ...(d.address ? ([["Endereço", d.address]] as [string, string][]) : []),
    ...(d.phone ? ([["Telefone", d.phone]] as [string, string][]) : []),
  ];
}
function apptTable(d: Appt): string {
  const rows = apptRows(d)
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#5c5850;font-size:14px;vertical-align:top;white-space:nowrap">${k}</td><td style="padding:6px 0;font-size:14px;font-weight:bold">${escapeHtml(v)}</td></tr>`,
    )
    .join("");
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border-top:1px solid #e6dcc8;border-bottom:1px solid #e6dcc8;width:100%">${rows}</table>`;
}
const apptText = (d: Appt) =>
  apptRows(d)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");

/** Links do app do cliente (o worker sabe o endereço público; o payload só leva o slug). */
export interface MailLinks {
  clientUrl: string;
}

export function renderEmail(
  job: EmailJob,
  appName: string,
  links: MailLinks = { clientUrl: "http://localhost:8082" },
): MailMessage {
  const firstName = job.data.name.split(" ")[0] || job.data.name;
  const client = links.clientUrl.replace(/\/$/, "");
  switch (job.template) {
    case "appointment_received":
    case "appointment_confirmed": {
      const d = job.data;
      const confirmed = job.template === "appointment_confirmed";
      const subject = confirmed
        ? `Horário confirmado: ${d.organizationName}, ${d.when}`
        : `Pedido recebido: ${d.organizationName}, ${d.when}`;
      const intro = confirmed
        ? `Seu horário na <strong>${escapeHtml(d.organizationName)}</strong> está confirmado.`
        : `A <strong>${escapeHtml(d.organizationName)}</strong> recebeu seu pedido e vai confirmar em breve. Avisaremos por e-mail.`;
      const cancel = d.cancelUntil
        ? `Se precisar, você pode cancelar pelo app até ${escapeHtml(d.cancelUntil)}.`
        : "Se precisar cancelar, fale com a barbearia.";
      const url = `${client}/horarios`;
      return {
        to: job.to,
        subject,
        html: layout(
          appName,
          confirmed ? "Horário confirmado" : "Pedido recebido",
          [`Olá, ${escapeHtml(firstName)}!`, intro],
          { label: "Ver meus horários", url },
          apptTable(d) +
            `<p style="margin:0 0 16px;line-height:1.5">${cancel}</p>`,
        ),
        text: `Olá, ${firstName}!\n\n${confirmed ? `Seu horário na ${d.organizationName} está confirmado.` : `A ${d.organizationName} recebeu seu pedido e vai confirmar em breve.`}\n\n${apptText(d)}\n\n${d.cancelUntil ? `Você pode cancelar pelo app até ${d.cancelUntil}.` : "Se precisar cancelar, fale com a barbearia."}\n\nMeus horários: ${url}`,
      };
    }
    case "appointment_rescheduled": {
      const d = job.data;
      const url = `${client}/horarios`;
      const intro = `A <strong>${escapeHtml(d.organizationName)}</strong> remarcou seu horário${d.previousWhen ? ` de ${escapeHtml(d.previousWhen)}` : ""} para <strong>${escapeHtml(d.when)}</strong>.`;
      const cancel = d.cancelUntil ? `Se o novo horário não der, você pode cancelar pelo app até ${escapeHtml(d.cancelUntil)}.` : "Se o novo horário não der, fale com a barbearia.";
      return {
        to: job.to,
        subject: `Horário remarcado: ${d.organizationName}, ${d.when}`,
        html: layout(
          appName,
          "Horário remarcado",
          [`Olá, ${escapeHtml(firstName)}!`, intro],
          { label: "Ver meus horários", url },
          apptTable(d) + `<p style="margin:0 0 16px;line-height:1.5">${cancel}</p>`,
        ),
        text: `Olá, ${firstName}!\n\nA ${d.organizationName} remarcou seu horário${d.previousWhen ? ` de ${d.previousWhen}` : ""} para ${d.when}.\n\n${apptText(d)}\n\n${d.cancelUntil ? `Você pode cancelar pelo app até ${d.cancelUntil}.` : "Se o novo horário não der, fale com a barbearia."}\n\nMeus horários: ${url}`,
      };
    }
    case "appointment_reminder": {
      const d = job.data;
      const soon = d.hoursBefore === 2;
      const subject = soon
        ? `Daqui a 2 horas: ${d.organizationName}, ${d.when}`
        : `Lembrete: ${d.organizationName}, ${d.when}`;
      const intro = soon
        ? `Seu horário na <strong>${escapeHtml(d.organizationName)}</strong> é daqui a cerca de 2 horas.`
        : `Passando para lembrar do seu horário na <strong>${escapeHtml(d.organizationName)}</strong>.`;
      const cancel = d.cancelUntil
        ? `Não vai conseguir ir? Cancele pelo app até ${escapeHtml(d.cancelUntil)} para liberar o horário.`
        : "Não vai conseguir ir? Avise a barbearia.";
      const url = `${client}/horarios`;
      return {
        to: job.to,
        subject,
        html: layout(
          appName,
          soon ? "Daqui a pouco" : "Lembrete do seu horário",
          [`Olá, ${escapeHtml(firstName)}!`, intro],
          { label: "Ver meus horários", url },
          apptTable(d) +
            `<p style="margin:0 0 16px;line-height:1.5">${cancel}</p>`,
        ),
        text: `Olá, ${firstName}!\n\n${soon ? `Seu horário na ${d.organizationName} é daqui a cerca de 2 horas.` : `Lembrete do seu horário na ${d.organizationName}.`}\n\n${apptText(d)}\n\n${d.cancelUntil ? `Não vai conseguir ir? Cancele pelo app até ${d.cancelUntil}.` : "Não vai conseguir ir? Avise a barbearia."}\n\nMeus horários: ${url}`,
      };
    }
    case "appointment_cancelled": {
      const d = job.data;
      const byShop = d.by === "barbershop";
      const subject = `Horário cancelado: ${d.organizationName}, ${d.when}`;
      const intro = byShop
        ? `A <strong>${escapeHtml(d.organizationName)}</strong> cancelou seu horário.`
        : `Seu horário na <strong>${escapeHtml(d.organizationName)}</strong> foi cancelado, como você pediu.`;
      const lines = [
        `Olá, ${escapeHtml(firstName)}!`,
        intro,
        ...(byShop && d.reason ? [`Motivo: ${escapeHtml(d.reason)}`] : []),
      ];
      const url = `${client}/b/${encodeURIComponent(d.slug)}`;
      return {
        to: job.to,
        subject,
        html: layout(
          appName,
          "Horário cancelado",
          lines,
          { label: "Marcar outro horário", url },
          apptTable(d),
        ),
        text: `Olá, ${firstName}!\n\n${byShop ? `A ${d.organizationName} cancelou seu horário.` : `Seu horário na ${d.organizationName} foi cancelado, como você pediu.`}${byShop && d.reason ? `\nMotivo: ${d.reason}` : ""}\n\n${apptText(d)}\n\nMarcar outro horário: ${url}`,
      };
    }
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
        html: layout(appName, "Convite para a equipe", lines, {
          label: "Aceitar convite",
          url: d.url,
        }),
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
        html: layout(appName, "Confirme seu e-mail", lines, {
          label: "Confirmar e-mail",
          url: job.data.url,
        }),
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
        html: layout(appName, "Redefinir senha", lines, {
          label: "Criar nova senha",
          url: job.data.url,
        }),
        text: `Olá, ${firstName}!\n\nPara criar uma nova senha no ${appName}, use o link abaixo (válido por 1 hora, uso único):\n${job.data.url}\n\nSe não foi você, ignore esta mensagem.`,
      };
    }
  }
}
