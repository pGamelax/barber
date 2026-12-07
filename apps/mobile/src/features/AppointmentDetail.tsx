import { APPOINTMENT_STATUS_LABEL, formatBRL } from "@barber/shared";
import { useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { dayLabel, todayIn, useAgenda, useAppointmentStatus } from "@/features/agenda";
import { PaymentSection } from "@/features/Checkout";
import { useWhatsappReminder } from "@/features/whatsapp";
import { useOrganization } from "@/features/organizations";
import { phoneToDisplay } from "@/lib/format";
import {
  Banner,
  Button,
  colors,
  fonts,
  radius,
  space,
  Tag,
  Text,
  TextField,
} from "@/ui";

const ACTION_LABEL = {
  confirmed: "Confirmar",
  completed: "Concluir sem receber agora",
  no_show: "Não compareceu",
  cancelled: "Cancelar agendamento",
} as const;

/**
 * Detalhe de um agendamento com as ações de status. No celular é uma tela própria; no
 * computador aparece no painel ao lado da agenda. `onDone` roda depois de cada mudança.
 */
export function AppointmentDetailBody({
  orgId,
  date,
  appointmentId,
  onDone,
}: {
  orgId: string;
  date: string;
  appointmentId: string;
  onDone: () => void;
}) {
  const agenda = useAgenda(orgId, date);
  const org = useOrganization(orgId);
  const staff = org.data?.myRole === "owner" || org.data?.myRole === "manager";
  const wa = useWhatsappReminder(orgId);
  const status = useAppointmentStatus(orgId);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");

  const all =
    agenda.data?.barbers.flatMap((b) =>
      b.appointments.map((a) => ({ a, barber: b })),
    ) ?? [];
  const found = all.find((x) => x.a.id === appointmentId);
  const data = date;
  const back = () => {
    setCancelling(false);
    setReason("");
    onDone();
  };

  return (
    <>
      {agenda.isPending ? <Text>Carregando…</Text> : null}
      {agenda.data && !found ? (
        <Banner tone="error">Agendamento não encontrado.</Banner>
      ) : null}
      {found ? (
        <View style={{ gap: space.lg }}>
          <View style={styles.hero}>
            <Text style={styles.heroEyebrow}>
              {dayLabel(data)} · com {found.barber.displayName}
            </Text>
            <Text style={styles.heroTime} testID="appt-time">
              {found.a.startTime}–{found.a.endTime}
            </Text>
            <Text style={styles.heroName}>{found.a.customer.name}</Text>
            <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
              <View style={styles.statusPill}>
                <Text
                  style={{
                    color: colors.cream,
                    fontSize: 12,
                    fontWeight: "700",
                  }}
                  testID="appt-status"
                >
                  {APPOINTMENT_STATUS_LABEL[found.a.status]}
                </Text>
              </View>
              {found.a.source !== "manual" ? (
                <View style={styles.statusPill}>
                  <Text
                    style={{
                      color: colors.cream,
                      fontSize: 12,
                      fontWeight: "700",
                    }}
                  >
                    Pelo link
                  </Text>
                </View>
              ) : null}
            </View>
            {found.a.customer.phone ? (
              <View
                style={{
                  flexDirection: "row",
                  gap: space.sm,
                  flexWrap: "wrap",
                }}
              >
                {found.a.status === "pending" || found.a.status === "confirmed" ? (
                  <DarkPill
                    testID="appt-whatsapp-reminder"
                    label={found.a.whatsappRemindedAt ? "Lembrar de novo" : "Lembrar pelo WhatsApp"}
                    onPress={() =>
                      wa.send(found.a, {
                        organizationName: org.data?.name ?? "barbearia",
                        barberName: found.barber.displayName,
                        date: data,
                        today: todayIn(org.data?.timezone),
                      })
                    }
                  />
                ) : null}
                <DarkPill
                  testID="appt-whatsapp"
                  label="WhatsApp"
                  onPress={() =>
                    void Linking.openURL(
                      `https://wa.me/${found.a.customer.phone!.replace(/\D/g, "")}`,
                    )
                  }
                />
                <DarkPill
                  label={`Ligar ${phoneToDisplay(found.a.customer.phone)}`}
                  onPress={() =>
                    void Linking.openURL(`tel:${found.a.customer.phone}`)
                  }
                />
              </View>
            ) : null}
            {found.a.whatsappRemindedAt ? (
              <Text style={styles.heroEyebrow} testID="appt-reminded">
                {`Lembrete enviado pelo WhatsApp ${new Date(found.a.whatsappRemindedAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: org.data?.timezone })}`}
              </Text>
            ) : null}
          </View>

          <View style={styles.card}>
            {found.a.services.map((s, i) => (
              <View key={i} style={styles.line}>
                <Text
                  style={{ flex: 1, color: colors.text, fontWeight: "600" }}
                >
                  {s.name}
                </Text>
                <Text variant="small">{s.durationMinutes} min</Text>
                <Text
                  style={{ color: colors.text, width: 90, textAlign: "right" }}
                >
                  {formatBRL(s.priceCents)}
                </Text>
              </View>
            ))}
            <View
              style={[
                styles.line,
                {
                  borderTopWidth: 1,
                  borderTopColor: colors.line,
                  paddingTop: space.sm,
                },
              ]}
            >
              <Text style={{ flex: 1, color: colors.text, fontWeight: "700" }}>
                Total
              </Text>
              <Text
                style={{
                  fontFamily: fonts.display,
                  fontSize: 18,
                  color: colors.text,
                }}
                testID="appt-total"
              >
                {formatBRL(found.a.totalPriceCents)}
              </Text>
            </View>
            {found.a.notes ? (
              <Text variant="small">Observação: {found.a.notes}</Text>
            ) : null}
          </View>

          {status.error ? (
            <Banner tone="error">{status.error.message}</Banner>
          ) : null}
          {found.a.allowedStatus.length === 0 &&
          (found.a.status === "confirmed" || found.a.status === "pending") ? (
            <Text variant="small">
              Concluir e marcar falta ficam disponíveis a partir do horário de
              início.
            </Text>
          ) : null}

          <PaymentSection orgId={orgId} a={found.a} staff={staff} onDone={() => undefined} />

          {cancelling ? (
            <View style={styles.card}>
              <TextField
                testID="cancel-reason"
                label="Motivo (opcional)"
                value={reason}
                onChangeText={setReason}
                maxLength={200}
                placeholder="Ex.: cliente pediu para remarcar"
              />
              <Button
                variant="danger"
                testID="cancel-confirm"
                label="Confirmar cancelamento"
                loading={status.isPending}
                onPress={() =>
                  status.mutate(
                    {
                      id: found.a.id,
                      status: "cancelled",
                      reason: reason.trim() || undefined,
                    },
                    { onSuccess: back },
                  )
                }
              />
              <Button
                variant="ghost"
                label="Voltar"
                onPress={() => setCancelling(false)}
              />
            </View>
          ) : (
            <View style={{ gap: space.sm }}>
              {found.a.allowedStatus
                .filter(
                  (s): s is "confirmed" | "completed" | "no_show" =>
                    s !== "cancelled" && s !== "pending",
                )
                .map((s) => (
                  <Button
                    key={s}
                    testID={`status-${s}`}
                    variant={s === "confirmed" ? "primary" : s === "completed" && found.a.canReceive ? "ghost" : "secondary"}
                    label={ACTION_LABEL[s]}
                    loading={status.isPending && status.variables?.status === s}
                    onPress={() =>
                      status.mutate(
                        { id: found.a.id, status: s },
                        { onSuccess: back },
                      )
                    }
                  />
                ))}
              {found.a.allowedStatus.includes("cancelled") ? (
                <Button
                  testID="status-cancelled"
                  variant="ghost"
                  label={ACTION_LABEL.cancelled}
                  onPress={() => setCancelling(true)}
                />
              ) : null}
            </View>
          )}
          {found.a.status === "cancelled" ||
          found.a.status === "no_show" ||
          found.a.status === "completed" ? (
            <Tag>{found.a.status === "completed" && !found.a.payment ? "Concluído · a receber" : "Este agendamento está encerrado."}</Tag>
          ) : null}
        </View>
      ) : null}
    </>
  );
}

/** Botão escuro para usar sobre o cartão creme (o secundário padrão some ali). */
function DarkPill({
  label,
  onPress,
  testID,
}: {
  label: string;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      role="button"
      onPress={onPress}
      style={({ pressed }) => [styles.darkPill, pressed && { opacity: 0.85 }]}
    >
      <Text style={{ color: colors.cream, fontWeight: "700", fontSize: 14 }}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  darkPill: {
    minHeight: 44,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.bg,
    justifyContent: "center",
  },
  hero: {
    backgroundColor: colors.cream,
    borderRadius: radius.xl,
    padding: space.xl - 4,
    gap: space.sm,
  },
  heroEyebrow: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
    color: "#4A463F",
  },
  heroTime: {
    fontFamily: fonts.display,
    fontSize: 34,
    lineHeight: 40,
    color: colors.bg,
  },
  heroName: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
    color: colors.bg,
  },
  statusPill: {
    backgroundColor: colors.bg,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    alignSelf: "flex-start",
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.sm,
  },
  line: { flexDirection: "row", alignItems: "center", gap: space.md },
});
