import { createTimeOffInput } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { brToIso, maskDate, maskTime, useCreateTimeOff, useSchedule } from "@/features/schedule";
import { goBack } from "@/features/session";
import { Banner, Button, ChoiceChips, Screen, ScreenHeader, Section, space, Text, TextField } from "@/ui";

const SHOP = "barbearia";

/** Nova folga (dias inteiros) ou bloqueio (horário num dia), da barbearia ou de um profissional. */
export default function NewTimeOff() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const schedule = useSchedule(orgId);
  const create = useCreateTimeOff(orgId);
  const s = schedule.data;

  const [kind, setKind] = useState<"dia" | "horario">("dia");
  const [who, setWho] = useState<string | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [startTime, setStartTime] = useState("12:00");
  const [endTime, setEndTime] = useState("13:00");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  const allowed = kind === "dia" ? (s?.timeOff.allDayFor ?? []) : (s?.timeOff.blockFor ?? []);
  const options = [
    ...(s?.timeOff.shop ? [{ value: SHOP, label: "Barbearia inteira" }] : []),
    ...(s?.barbers ?? []).filter((b) => allowed.includes(b.id)).map((b) => ({ value: b.id, label: b.isMe ? `${b.displayName} (você)` : b.displayName })),
  ];
  const current = options.some((o) => o.value === who) ? who : (options[0]?.value ?? null);

  async function submit() {
    const sIso = brToIso(startDate);
    const eIso = endDate ? brToIso(endDate) : sIso;
    const next: Record<string, string> = {};
    if (!sIso) next.startDate = "Informe a data como 10/03/2027.";
    if (kind === "dia" && endDate && !eIso) next.endDate = "Informe a data como 12/03/2027.";
    if (!current) next.form = "Você não tem permissão para lançar este tipo de folga.";
    if (!Object.keys(next).length) {
      const parsed = createTimeOffInput.safeParse({
        barberId: current === SHOP ? null : current,
        allDay: kind === "dia",
        startDate: sIso,
        ...(kind === "dia" ? { endDate: eIso } : { startTime, endTime }),
        reason,
      });
      if (!parsed.success) for (const i of parsed.error.issues) next[String(i.path[0] ?? "form")] ??= i.message;
      else {
        setErrors({});
        try {
          await create.mutateAsync(parsed.data);
          router.dismissTo(`/barbearia/${orgId}/mais/horarios?secao=folgas` as never);
        } catch (e) {
          setErrors({ form: e instanceof Error ? e.message : "Não foi possível salvar." });
        }
        return;
      }
    }
    setErrors(next);
  }

  return (
    <Screen>
      <ScreenHeader title="Folga ou bloqueio" onBack={() => goBack(`/barbearia/${orgId}/mais/horarios?secao=folgas`)} backLabel="Cancelar" />
      {schedule.isPending ? <Text>Carregando…</Text> : null}
      {s ? (
        <View style={{ gap: space.lg }}>
          <Section title="O quê">
            <ChoiceChips
              testID="to-kind"
              label="Tipo"
              value={kind}
              onChange={setKind}
              options={[
                { value: "dia", label: "Dia(s) inteiro(s)" },
                { value: "horario", label: "Horário num dia" },
              ]}
              hint={kind === "dia" ? "Férias, folga, feriado." : "Almoço diferente, compromisso, consulta."}
            />
            {options.length ? (
              <ChoiceChips testID="to-who" label="Para quem" value={current ?? ""} onChange={setWho} options={options} />
            ) : (
              <Banner tone="info">Você não tem permissão para lançar {kind === "dia" ? "folgas" : "bloqueios"}.</Banner>
            )}
          </Section>
          <Section title="Quando">
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <View style={{ flex: 1 }}>
                <TextField
                  testID="to-start-date"
                  label={kind === "dia" ? "De" : "Dia"}
                  value={startDate}
                  onChangeText={(t) => setStartDate(maskDate(t))}
                  placeholder="10/03/2027"
                  inputMode="numeric"
                  keyboardType="number-pad"
                  maxLength={10}
                  error={errors.startDate}
                />
              </View>
              {kind === "dia" ? (
                <View style={{ flex: 1 }}>
                  <TextField
                    testID="to-end-date"
                    label="Até (opcional)"
                    value={endDate}
                    onChangeText={(t) => setEndDate(maskDate(t))}
                    placeholder="12/03/2027"
                    inputMode="numeric"
                    keyboardType="number-pad"
                    maxLength={10}
                    error={errors.endDate}
                  />
                </View>
              ) : null}
            </View>
            {kind === "horario" ? (
              <View style={{ flexDirection: "row", gap: space.sm }}>
                <View style={{ flex: 1 }}>
                  <TextField testID="to-start-time" label="Das" value={startTime} onChangeText={(t) => setStartTime(maskTime(t))} inputMode="numeric" keyboardType="number-pad" maxLength={5} error={errors.startTime} />
                </View>
                <View style={{ flex: 1 }}>
                  <TextField testID="to-end-time" label="Até" value={endTime} onChangeText={(t) => setEndTime(maskTime(t))} inputMode="numeric" keyboardType="number-pad" maxLength={5} error={errors.endTime} />
                </View>
              </View>
            ) : null}
            <TextField testID="to-reason" label="Motivo (opcional)" value={reason} onChangeText={setReason} maxLength={120} placeholder="Ex.: Férias, Natal, consulta médica" />
          </Section>
          {errors.form ? <Banner tone="error" testID="to-error">{errors.form}</Banner> : null}
          <Button testID="to-submit" label="Salvar" onPress={submit} loading={create.isPending} disabled={!options.length} />
        </View>
      ) : null}
    </Screen>
  );
}
