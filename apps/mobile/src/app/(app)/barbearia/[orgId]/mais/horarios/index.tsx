import { BR_TIMEZONES, type WeekRange } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { photoUrl } from "@/lib/config";
import { useContext, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { isoToBr, summarizeWeek, useDeleteTimeOff, useSchedule, useSetBusinessHours, useTimeOff } from "@/features/schedule";
import { goBack } from "@/features/session";
import { validateWeek, WeekEditor, type DraftRange } from "@/features/WeekEditor";
import { Avatar, Banner, Button, colors, Fab, Icon, radius, Screen, ScreenHeader, Segmented, space, TabBarInsetContext, Tag, Text, LoadError } from "@/ui";

type Section = "barbearia" | "profissionais" | "folgas";
/** Sugestão para quem ainda não cadastrou: segunda a sábado, 9h às 19h (só vale ao salvar). */
const SUGGESTION: DraftRange[] = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "19:00" }));

export default function Hours() {
  const { orgId, secao } = useLocalSearchParams<{ orgId: string; secao?: Section }>();
  const schedule = useSchedule(orgId);
  const timeOff = useTimeOff(orgId);
  const save = useSetBusinessHours(orgId);
  const remove = useDeleteTimeOff(orgId);
  const tabInset = useContext(TabBarInsetContext);
  const [section, setSection] = useState<Section>(secao ?? "barbearia");
  const [draft, setDraft] = useState<DraftRange[] | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [saved, setSaved] = useState(false);

  const s = schedule.data;
  // Carrega o rascunho uma vez; sem horário cadastrado, começa pela sugestão.
  useEffect(() => {
    if (s && draft === null) setDraft(s.businessHours.length ? s.businessHours : SUGGESTION);
  }, [s, draft]);
  useEffect(() => {
    if (secao) setSection(secao);
  }, [secao]);

  async function saveBusiness() {
    if (!draft) return;
    const errs = validateWeek(draft);
    setErrors(errs);
    setSaved(false);
    if (Object.keys(errs).length) return;
    await save.mutateAsync(draft as WeekRange[]).then(() => setSaved(true), () => undefined);
  }

  const canAddTimeOff = !!s && (s.timeOff.shop || s.timeOff.allDayFor.length > 0 || s.timeOff.blockFor.length > 0);
  const items = timeOff.data ?? [];

  return (
    <View style={{ flex: 1 }}>
      <Screen width="wide">
        <ScreenHeader title="Horários" onBack={() => goBack(`/barbearia/${orgId}/mais`)} backLabel="Voltar para Mais" />
        <Segmented
          testID="hours-section"
          label="Seções de horários"
          value={section}
          onChange={setSection}
          options={[
            { value: "barbearia", label: "Barbearia" },
            { value: "profissionais", label: "Profissionais" },
            { value: "folgas", label: items.length ? `Folgas · ${items.length}` : "Folgas" },
          ]}
        />
        {schedule.isError ? <LoadError error={schedule.error} fallback="Não foi possível carregar os horários." onRetry={() => void schedule.refetch()} /> : null}
        {schedule.isPending ? <Text>Carregando…</Text> : null}

        {s && draft && section === "barbearia" ? (
          <View style={{ gap: space.lg }}>
            {s.businessHours.length === 0 ? (
              <Banner tone="info" testID="hours-suggestion">
                Ainda sem horário cadastrado. Preenchemos uma sugestão (segunda a sábado, 9h às 19h): ajuste e salve.
              </Banner>
            ) : (
              <Text variant="small">
                Horário em que a barbearia atende. Fuso: {(BR_TIMEZONES.find((t) => t.value === s.timezone)?.label ?? s.timezone).split(" (")[0]}.
              </Text>
            )}
            {!s.canEditBusiness ? <Banner tone="info">Só o proprietário e gerentes alteram o funcionamento.</Banner> : null}
            <WeekEditor value={draft} onChange={(v) => (setDraft(v), setSaved(false))} errors={errors} disabled={!s.canEditBusiness} testID="day" />
            {save.error ? <Banner tone="error">{save.error.message}</Banner> : null}
            {saved ? (
              <Banner tone="success" testID="hours-saved">
                Horário salvo.
              </Banner>
            ) : null}
            {s.canEditBusiness ? <Button testID="hours-save" label="Salvar horário da barbearia" onPress={saveBusiness} loading={save.isPending} /> : null}
          </View>
        ) : null}

        {s && section === "profissionais" ? (
          <View style={{ gap: space.sm }}>
            <Text variant="small">Por padrão, cada profissional atende no horário da barbearia. Toque para definir dias e horas diferentes.</Text>
            {s.barbers
              .filter((b) => b.isActive)
              .map((b) => (
                <Pressable
                  key={b.id}
                  testID={`barber-hours-${b.displayName}`}
                  role={b.canEdit ? "button" : undefined}
                  aria-label={`Horário de ${b.displayName}`}
                  disabled={!b.canEdit}
                  onPress={() => router.push(`/barbearia/${orgId}/mais/horarios/profissional/${b.id}` as never)}
                  style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceRaised }]}
                >
                  <Avatar name={b.displayName} size={40} uri={photoUrl(b.photoId)} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.rowTitle}>
                      {b.displayName}
                      {b.isMe ? " · você" : ""}
                    </Text>
                    <Text variant="small" testID={`barber-hours-summary-${b.displayName}`}>
                      {b.followsBusinessHours ? "Segue o horário da barbearia" : summarizeWeek(b.ranges)}
                    </Text>
                  </View>
                  {b.canEdit ? <Icon name="chevron" size={18} color={colors.muted} /> : null}
                </Pressable>
              ))}
            {s.barbers.every((b) => !b.isActive) ? <Text variant="small">Nenhum profissional ativo. Cadastre a equipe primeiro.</Text> : null}
          </View>
        ) : null}

        {s && section === "folgas" ? (
          <View style={{ gap: space.sm }}>
            <Text variant="small">Férias, folgas, feriados em que a barbearia fecha e horários bloqueados. Nesses períodos ninguém agenda.</Text>
            {remove.error ? <Banner tone="error">{remove.error.message}</Banner> : null}
            {timeOff.isSuccess && items.length === 0 ? (
              <View style={styles.empty} testID="timeoff-empty">
                <Icon name="calendar" size={28} color={colors.muted} />
                <Text variant="small" style={{ textAlign: "center" }}>
                  Nenhuma folga ou bloqueio programado.
                </Text>
              </View>
            ) : null}
            {items.map((i) => (
              <View key={i.id} style={styles.row} testID={`timeoff-${i.reason ?? i.id}`}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.rowTitle}>
                    {i.allDay
                      ? i.startDate === i.endDate
                        ? isoToBr(i.startDate)
                        : `${isoToBr(i.startDate)} a ${isoToBr(i.endDate)}`
                      : `${isoToBr(i.startDate)}, ${i.startTime}–${i.endTime}`}
                  </Text>
                  <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                    <Tag tone={i.barberId ? "neutral" : "accent"}>{i.barberName ?? "Barbearia fechada"}</Tag>
                    <Tag>{i.allDay ? "Dia inteiro" : "Bloqueio"}</Tag>
                    {i.reason ? <Tag>{i.reason}</Tag> : null}
                  </View>
                </View>
                {i.canDelete ? (
                  <Button variant="ghost" label="Remover" testID={`timeoff-remove-${i.reason ?? i.id}`} disabled={remove.isPending} onPress={() => remove.mutate(i.id)} />
                ) : null}
              </View>
            ))}
            {canAddTimeOff ? <View style={{ height: 64 }} /> : null}
          </View>
        ) : null}
      </Screen>
      {section === "folgas" && canAddTimeOff ? (
        <View style={[styles.fab, { bottom: tabInset + space.lg }]} pointerEvents="box-none">
          <Fab testID="new-timeoff" label="Nova folga ou bloqueio" onPress={() => router.push(`/barbearia/${orgId}/mais/horarios/folga` as never)} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.md + 2, minHeight: 64 },
  rowTitle: { fontWeight: "600", fontSize: 15, color: colors.text },
  empty: { alignItems: "center", gap: space.sm, paddingVertical: 40, borderRadius: radius.xl, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.lineStrong },
  fab: { position: "absolute", right: space.lg },
});
