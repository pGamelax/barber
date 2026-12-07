import { useMutation, useQueryClient } from "@tanstack/react-query";
import { whatsappLink, whatsappText, type AgendaAppointment } from "@barber/shared";
import { Linking } from "react-native";
import { api } from "@/lib/api";
import { addDays } from "./agenda";

/** "hoje às 10:00", "amanhã às 10:00", "sábado, 12/12 às 10:00". */
export function whenText(date: string, time: string, today: string): string {
  if (date === today) return `hoje às ${time}`;
  if (date === addDays(today, 1)) return `amanhã às ${time}`;
  const d = new Date(`${date}T12:00:00Z`);
  const wd = d.toLocaleDateString("pt-BR", { weekday: "long", timeZone: "UTC" });
  return `${wd}, ${date.slice(8, 10)}/${date.slice(5, 7)} às ${time}`;
}

/** Abre o WhatsApp com o lembrete pronto e marca como enviado (P-34). */
export function useWhatsappReminder(orgId: string) {
  const qc = useQueryClient();
  const mark = useMutation({
    mutationFn: (id: string) => api<{ whatsappRemindedAt: string }>(`/v1/orgs/${orgId}/appointments/${id}/whatsapp-reminded`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["agenda", orgId] }),
  });
  return {
    pending: mark.isPending ? mark.variables : null,
    send(a: AgendaAppointment, ctx: { organizationName: string; barberName: string; date: string; today: string }) {
      if (!a.customer.phone) return;
      const text = whatsappText.reminder({
        customerName: a.customer.name,
        organizationName: ctx.organizationName,
        when: whenText(ctx.date, a.startTime, ctx.today),
        barberName: ctx.barberName,
        services: a.services.map((s) => s.name),
      });
      void Linking.openURL(whatsappLink(a.customer.phone, text));
      mark.mutate(a.id);
    },
  };
}
