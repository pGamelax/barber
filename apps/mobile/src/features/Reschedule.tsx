import { formatBRL, type AgendaAppointment } from "@barber/shared";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { addDays, dayLabel, todayIn, useReschedule, useRescheduleSlots } from "@/features/agenda";
import { useOrganization } from "@/features/organizations";
import { SlotPicker } from "@/features/SlotPicker";
import { useTeam } from "@/features/team";
import { ApiError } from "@/lib/api";
import { Banner, Button, ChoiceChips, colors, radius, space, Text } from "@/ui";

/** Remarcar (ADR-055): profissional (quem faz os mesmos serviços), dia e horário, com encaixe. */
export function RescheduleForm({ orgId, a, date, onDone, onCancel }: { orgId: string; a: AgendaAppointment; date: string; onDone: (newDate: string) => void; onCancel: () => void }) {
  const org = useOrganization(orgId);
  const team = useTeam(orgId);
  const today = todayIn(org.data?.timezone);
  const [barberId, setBarberId] = useState(a.barberId);
  const [day, setDay] = useState(date >= today ? date : today);
  const [fit, setFit] = useState(false);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const days = useMemo(() => Array.from({ length: 28 }, (_, i) => addDays(today, i)), [today]);
  const able = (team.data?.barbers ?? []).filter((b) => b.isActive && a.services.every((s) => b.serviceIds.includes(s.serviceId)));
  const slots = useRescheduleSlots(orgId, a.id, { date: day, barberId, fit });
  const move = useReschedule(orgId);

  function confirm() {
    if (!startsAt) return;
    setError(null);
    move.mutate(
      { id: a.id, input: { barberId, startsAt, ...(fit ? { fit: true } : {}) } },
      {
        onSuccess: () => onDone(day),
        onError: (e) => {
          setError(e instanceof ApiError && e.code === "SLOT_UNAVAILABLE" ? "Esse horário acabou de ser ocupado. Escolha outro." : e.message);
          void slots.refetch();
        },
      },
    );
  }

  return (
    <View style={{ gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface }} testID="reschedule">
      <Text variant="label">Remarcar · {a.services.map((s) => s.name).join(" + ")} · {formatBRL(a.totalPriceCents)}</Text>
      {able.length > 1 ? (
        <ChoiceChips
          testID="rs-barber"
          label="Profissional"
          value={barberId}
          onChange={(v) => (setBarberId(v), setStartsAt(null))}
          options={able.map((b) => ({ value: b.id, label: b.displayName }))}
        />
      ) : null}
      <SlotPicker days={days} today={today} date={day} onDate={(d) => (setDay(d), setStartsAt(null))} slots={slots} value={startsAt} onChange={setStartsAt} fit={fit} onFit={(on) => (setFit(on), setStartsAt(null))} testID="rs" />
      {startsAt ? (
        <Text variant="small" testID="rs-summary">
          Novo horário: {dayLabel(day)} às {slots.data?.slots.find((s) => s.startsAt === startsAt)?.time}
          {barberId !== a.barberId ? ` com ${able.find((b) => b.id === barberId)?.displayName}` : ""}
          {fit ? " (encaixe)" : ""}. O cliente com conta recebe o aviso.
        </Text>
      ) : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <Button testID="rs-confirm" label="Confirmar remarcação" onPress={confirm} disabled={!startsAt} loading={move.isPending} />
        <Button variant="ghost" label="Voltar" onPress={onCancel} />
      </View>
    </View>
  );
}
