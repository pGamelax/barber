import { APPOINTMENT_STATUS_LABEL } from "@barber/shared";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { addDays, dayLabel, todayIn, useAgenda } from "@/features/agenda";
import { useOrganization } from "@/features/organizations";
import { goBack } from "@/features/session";
import { useWhatsappReminder } from "@/features/whatsapp";
import { phoneToDisplay } from "@/lib/format";
import { Banner, Button, colors, IconButton, LoadError, radius, Screen, ScreenHeader, space, Tag, Text } from "@/ui";

/**
 * Lembretes pelo WhatsApp (P-34): os agendamentos do dia (amanhã, por padrão), cada um com o
 * botão que abre a conversa com o lembrete pronto. Marca quem já recebeu, para a equipe toda.
 */
export default function WhatsappReminders() {
  const { orgId, data } = useLocalSearchParams<{ orgId: string; data?: string }>();
  const org = useOrganization(orgId);
  const today = todayIn(org.data?.timezone);
  const [date, setDate] = useState(data ?? addDays(today, 1));
  const agenda = useAgenda(orgId, org.data ? date : undefined);
  const wa = useWhatsappReminder(orgId);
  const items = (agenda.data?.barbers ?? [])
    .flatMap((b) => b.appointments.map((a) => ({ a, barber: b.displayName })))
    .filter((x) => x.a.status === "pending" || x.a.status === "confirmed")
    .sort((x, y) => x.a.startTime.localeCompare(y.a.startTime));
  const sent = items.filter((x) => x.a.whatsappRemindedAt).length;
  const withPhone = items.filter((x) => x.a.customer.phone).length;

  return (
    <Screen width="wide">
      <ScreenHeader title="Lembretes pelo WhatsApp" eyebrow={org.data?.name} onBack={() => goBack(`/barbearia/${orgId}/agenda`)} backLabel="Voltar para a agenda" />
      <View style={styles.nav}>
        <IconButton icon="back" label="Dia anterior" onPress={() => setDate(addDays(date, -1))} testID="wr-prev" />
        <Text variant="title" style={{ flex: 1, textAlign: "center" }} testID="wr-date">
          {date === today ? "Hoje" : date === addDays(today, 1) ? "Amanhã" : dayLabel(date)}
        </Text>
        <IconButton icon="chevron" label="Próximo dia" onPress={() => setDate(addDays(date, 1))} testID="wr-next" />
      </View>
      <Text variant="small" testID="wr-count">
        {items.length
          ? `${sent} de ${withPhone} ${withPhone === 1 ? "lembrete enviado" : "lembretes enviados"}${items.length > withPhone ? ` · ${items.length - withPhone} sem telefone` : ""}`
          : ""}
      </Text>
      <Banner tone="info">O WhatsApp abre com a mensagem pronta; é só tocar em enviar. O envio fica marcado para toda a equipe.</Banner>
      {agenda.isError ? <LoadError error={agenda.error} fallback="Não foi possível carregar a agenda." onRetry={() => void agenda.refetch()} /> : null}
      {agenda.isPending ? <Text>Carregando…</Text> : null}
      {agenda.data && items.length === 0 ? <Text variant="small">Nenhum agendamento neste dia.</Text> : null}
      <View style={{ gap: space.sm }}>
        {items.map(({ a, barber }) => (
          <View key={a.id} style={[styles.row, a.whatsappRemindedAt && { opacity: 0.7 }]} testID={`wr-${a.customer.name}`}>
            <Text style={{ width: 52, fontWeight: "700", color: colors.text }}>{a.startTime}</Text>
            <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
              <Text style={{ fontWeight: "600", color: colors.text }} numberOfLines={1}>
                {a.customer.name}
              </Text>
              <Text variant="small" numberOfLines={1}>
                {[barber, a.customer.phone ? phoneToDisplay(a.customer.phone) : "sem telefone", a.status === "pending" ? APPOINTMENT_STATUS_LABEL.pending : null].filter(Boolean).join(" · ")}
              </Text>
            </View>
            {a.whatsappRemindedAt ? <Tag tone="accent">Enviado</Tag> : null}
            {a.customer.phone ? (
              <Button
                testID={`wr-send-${a.customer.name}`}
                variant={a.whatsappRemindedAt ? "ghost" : "primary"}
                label={a.whatsappRemindedAt ? "De novo" : "Enviar"}
                loading={wa.pending === a.id}
                onPress={() => wa.send(a, { organizationName: org.data?.name ?? "barbearia", barberName: barber, date, today })}
              />
            ) : null}
          </View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: "row", alignItems: "center", gap: space.sm },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface },
});
