import { WEEKDAYS, type WeekRange } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useSchedule, useSetBarberHours } from "@/features/schedule";
import { goBack } from "@/features/session";
import { validateWeek, WeekEditor, type DraftRange } from "@/features/WeekEditor";
import { Banner, Button, Screen, ScreenHeader, space, Text, ToggleRow } from "@/ui";

export default function BarberHours() {
  const { orgId, barberId } = useLocalSearchParams<{ orgId: string; barberId: string }>();
  const schedule = useSchedule(orgId);
  const save = useSetBarberHours(orgId);
  const s = schedule.data;
  const barber = s?.barbers.find((b) => b.id === barberId);
  const [follow, setFollow] = useState(true);
  const [draft, setDraft] = useState<DraftRange[] | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});

  useEffect(() => {
    if (s && barber && draft === null) {
      setFollow(barber.followsBusinessHours);
      // Ao personalizar, parte do horário da barbearia.
      setDraft(barber.followsBusinessHours ? s.businessHours : barber.ranges);
    }
  }, [s, barber, draft]);

  const businessOf = (d: number) => {
    const rs = (s?.businessHours ?? []).filter((r) => r.weekday === d);
    return rs.length ? `Barbearia: ${rs.map((r) => `${r.start}–${r.end}`).join(", ")}` : `Barbearia fechada na ${WEEKDAYS[d]!.toLowerCase()}`;
  };

  async function submit() {
    if (!draft) return;
    if (!follow) {
      const errs = validateWeek(draft);
      setErrors(errs);
      if (Object.keys(errs).length) return;
    }
    await save
      .mutateAsync({ barberId, input: follow ? { followBusinessHours: true } : { followBusinessHours: false, ranges: draft as WeekRange[] } })
      .then(() => router.dismissTo(`/barbearia/${orgId}/mais/horarios?secao=profissionais` as never), () => undefined);
  }

  return (
    <Screen>
      <ScreenHeader title={barber ? `Horário de ${barber.displayName}` : "Horário"} onBack={() => goBack(`/barbearia/${orgId}/mais/horarios`)} backLabel="Cancelar" />
      {schedule.isPending ? <Text>Carregando…</Text> : null}
      {s && !barber ? <Banner tone="error">Profissional não encontrado.</Banner> : null}
      {s && barber && draft ? (
        <View style={{ gap: space.lg }}>
          {!barber.canEdit ? <Banner tone="info">Você pode consultar, mas não alterar este horário.</Banner> : null}
          {s.businessHours.length === 0 ? <Banner tone="info">Cadastre primeiro o horário da barbearia: a jornada precisa ficar dentro dele.</Banner> : null}
          <ToggleRow
            testID="follow-business"
            label="Mesmo horário da barbearia"
            hint="Desligue para escolher dias e horas diferentes (por exemplo, folga às terças)."
            value={follow}
            onChange={setFollow}
            disabled={!barber.canEdit}
          />
          {!follow ? (
            <WeekEditor value={draft} onChange={setDraft} errors={errors} hint={businessOf} disabled={!barber.canEdit} testID="bday" />
          ) : null}
          {save.error ? <Banner tone="error" testID="barber-hours-error">{save.error.message}</Banner> : null}
          {barber.canEdit ? <Button testID="barber-hours-save" label="Salvar" onPress={submit} loading={save.isPending} /> : null}
        </View>
      ) : null}
    </Screen>
  );
}
