/**
 * Mensagens prontas para o WhatsApp (P-34): a equipe toca no botão, o WhatsApp abre com o texto
 * pronto e a pessoa envia. Sem API da Meta, sem custo. Textos curtos, no tom de barbearia.
 */
export type WhatsAppAppointment = {
  customerName: string;
  organizationName: string;
  /** "amanhã às 10:00", "sábado, 12/12 às 10:00"… já formatado no fuso da barbearia. */
  when: string;
  barberName: string;
  services: string[];
};

const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;

export const whatsappText = {
  /** Lembrete (véspera ou dia): pede confirmação. */
  reminder: (a: WhatsAppAppointment) =>
    `Oi, ${first(a.customerName)}! Passando para lembrar do seu horário na ${a.organizationName} ${a.when}, com ${a.barberName} (${a.services.join(" + ")}). Confirma pra gente? Se precisar remarcar, é só responder aqui.`,
  /** Confirmação logo depois de agendar. */
  confirmation: (a: WhatsAppAppointment) =>
    `Oi, ${first(a.customerName)}! Seu horário na ${a.organizationName} está confirmado: ${a.when}, com ${a.barberName} (${a.services.join(" + ")}). Até lá!`,
  /** Cliente que não vem há um tempo. */
  comeBack: (p: { customerName: string; organizationName: string; bookingUrl?: string | null }) =>
    `Oi, ${first(p.customerName)}! Faz um tempinho que você não aparece na ${p.organizationName}. Bora dar um trato no visual?${p.bookingUrl ? ` Agende por aqui: ${p.bookingUrl}` : " Me fala o melhor dia que eu já reservo."}`,
  /** Aniversário. */
  birthday: (p: { customerName: string; organizationName: string; bookingUrl?: string | null }) =>
    `Feliz aniversário, ${first(p.customerName)}! 🎉 A equipe da ${p.organizationName} te deseja um ótimo dia.${p.bookingUrl ? ` Quando quiser, é só agendar: ${p.bookingUrl}` : ""}`,
};

/** Link que abre a conversa com o texto pronto (telefone no formato +55…). */
export function whatsappLink(phoneE164: string, text?: string): string {
  const digits = phoneE164.replace(/\D/g, "");
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}
