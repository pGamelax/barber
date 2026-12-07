import { createAppointmentInput, formatBRL, type CustomerSummary } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { addDays, dayNumber, todayIn, useCreateAppointment, useCustomerSearch, useSlots, weekdayShort } from "@/features/agenda";
import { useCustomer } from "@/features/customers";
import { useOrganization } from "@/features/organizations";
import { useServices } from "@/features/services";
import { goBack } from "@/features/session";
import { useTeam } from "@/features/team";
import { ApiError } from "@/lib/api";
import { phoneFromInput, phoneToDisplay } from "@/lib/format";
import { Banner, Button, ChoiceChips, colors, fonts, MultiChips, radius, Screen, ScreenHeader, Section, space, Text, TextField } from "@/ui";

/** Agendamento pela equipe (dono e gerente): serviços → profissional → dia → horário → cliente. */
export default function NewAppointment() {
  const params = useLocalSearchParams<{ orgId: string; data?: string; barberId?: string; hora?: string; clienteId?: string }>();
  const { orgId } = params;
  const org = useOrganization(orgId);
  const services = useServices(orgId);
  const team = useTeam(orgId);
  const create = useCreateAppointment(orgId);
  const today = todayIn(org.data?.timezone);

  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [barberId, setBarberId] = useState<string | null>(params.barberId ?? null);
  const [date, setDate] = useState(params.data && params.data >= today ? params.data : today);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<CustomerSummary | null>(null);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const active = (services.data ?? []).filter((s) => s.isActive);
  // Só quem faz todos os serviços escolhidos.
  const able = (team.data?.barbers ?? []).filter((b) => b.isActive && serviceIds.every((id) => b.serviceIds.includes(id)));
  const currentBarber = able.some((b) => b.id === barberId) ? barberId : able.length === 1 ? able[0]!.id : null;
  const slots = useSlots(orgId, { date, barberId: currentBarber, serviceIds });
  const search = useCustomerSearch(orgId, picked ? "" : query);
  // Aberto pela ficha do cliente ("Agendar"): o cliente já vem escolhido.
  const fromCard = useCustomer(orgId, params.clienteId);
  useEffect(() => {
    if (fromCard.data && !picked) setPicked({ id: fromCard.data.id, fullName: fromCard.data.fullName, phone: fromCard.data.phone, email: fromCard.data.email, noShows: fromCard.data.stats.noShows });
  }, [fromCard.data]);
  const days = useMemo(() => Array.from({ length: 21 }, (_, i) => addDays(today, i)), [today]);

  // A hora sugerida pela agenda (toque num trecho livre) é escolhida quando aparece na lista.
  useEffect(() => {
    if (params.hora && !startsAt && slots.data) {
      const s = slots.data.slots.find((x) => x.time >= params.hora!);
      if (s) setStartsAt(s.startsAt);
    }
  }, [params.hora, slots.data, startsAt]);
  useEffect(() => setStartsAt((cur) => (slots.data?.slots.some((s) => s.startsAt === cur) ? cur : null)), [slots.data]);

  async function submit() {
    setError(null);
    const phone = newPhone.trim() ? phoneFromInput(newPhone) : null;
    if (phone === undefined) return setError("Telefone inválido. Use DDD + número, ex.: 11 98888-7777.");
    const parsed = createAppointmentInput.safeParse({
      barberId: currentBarber,
      serviceIds,
      startsAt,
      customer: picked ? { id: picked.id } : { fullName: newName || query, phone },
      notes,
    });
    if (!parsed.success) {
      const i = parsed.error.issues[0]!;
      const field = String(i.path[0]);
      return setError(
        field === "barberId" ? "Escolha o profissional." : field === "startsAt" ? "Escolha o horário." : field === "customer" ? "Informe o nome do cliente." : i.message,
      );
    }
    try {
      await create.mutateAsync(parsed.data);
      router.dismissTo(`/barbearia/${orgId}/agenda?data=${date}` as never);
    } catch (e) {
      setError(e instanceof ApiError && e.code === "SLOT_UNAVAILABLE" ? "Esse horário acabou de ser ocupado. Escolha outro." : e instanceof Error ? e.message : "Não foi possível agendar.");
      void slots.refetch();
    }
  }

  const chosen = slots.data;
  return (
    <Screen>
      <ScreenHeader title="Novo agendamento" onBack={() => goBack(`/barbearia/${orgId}/agenda`)} backLabel="Cancelar" />
      <Section title="Serviços">
        {active.length ? (
          <MultiChips testID="na-services" label="O que vai ser feito" value={serviceIds} onChange={setServiceIds} options={active.map((s) => ({ value: s.id, label: s.name }))} />
        ) : (
          <Text variant="small">Cadastre os serviços em Mais → Serviços.</Text>
        )}
      </Section>

      {serviceIds.length ? (
        <Section title="Profissional">
          {able.length ? (
            <ChoiceChips testID="na-barber" label="Quem atende" value={currentBarber ?? ""} onChange={setBarberId} options={able.map((b) => ({ value: b.id, label: b.displayName }))} />
          ) : (
            <Text variant="small">Ninguém da equipe faz todos esses serviços juntos.</Text>
          )}
        </Section>
      ) : null}

      {currentBarber ? (
        <Section title="Quando">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {days.map((d) => {
              const on = d === date;
              return (
                <Pressable key={d} testID={`na-day-${d}`} role="radio" aria-checked={on} onPress={() => setDate(d)} style={[styles.day, on && styles.dayOn]}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: on ? colors.bg : colors.muted, textTransform: "capitalize" }}>{d === today ? "hoje" : weekdayShort(d)}</Text>
                  <Text style={{ fontFamily: fonts.display, fontSize: 17, color: on ? colors.bg : colors.text }}>{dayNumber(d)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {slots.isPending ? <Text variant="small">Buscando horários…</Text> : null}
          {slots.error ? <Banner tone="error">{slots.error.message}</Banner> : null}
          {chosen && chosen.slots.length === 0 ? <Text variant="small">Sem horário livre neste dia.</Text> : null}
          <View style={styles.slots}>
            {chosen?.slots.map((s) => {
              const on = s.startsAt === startsAt;
              return (
                <Pressable key={s.startsAt} testID={`na-slot-${s.time}`} role="radio" aria-checked={on} onPress={() => setStartsAt(s.startsAt)} style={[styles.slot, on && styles.slotOn]}>
                  <Text style={{ fontWeight: "700", fontSize: 14, color: on ? colors.onAccent : colors.text }}>{s.time}</Text>
                </Pressable>
              );
            })}
          </View>
          {chosen ? (
            <Text variant="small" testID="na-summary">
              {chosen.durationMinutes} min · {formatBRL(chosen.totalPriceCents)}
            </Text>
          ) : null}
        </Section>
      ) : null}

      {startsAt ? (
        <Section title="Cliente">
          {picked ? (
            <View style={styles.picked}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: "700", color: colors.text }}>{picked.fullName}</Text>
                <Text variant="small">{picked.phone ? phoneToDisplay(picked.phone) : (picked.email ?? "")}</Text>
                {picked.noShows ? (
                  <Text variant="small" style={{ color: colors.danger, fontWeight: "700" }} testID="na-noshows">
                    {`Atenção: já faltou ${picked.noShows} ${picked.noShows === 1 ? "vez" : "vezes"}`}
                  </Text>
                ) : null}
              </View>
              <Button variant="ghost" label="Trocar" onPress={() => setPicked(null)} />
            </View>
          ) : (
            <>
              <TextField testID="na-customer" label="Nome ou telefone" value={query} onChangeText={setQuery} placeholder="Busque quem já veio ou digite um nome novo" />
              {(search.data ?? []).map((c) => (
                <Pressable key={c.id} testID={`na-customer-${c.fullName}`} role="button" onPress={() => setPicked(c)} style={styles.result}>
                  <Text style={{ fontWeight: "600", color: colors.text }}>
                    {c.fullName}
                    {c.noShows ? <Text style={{ color: colors.danger }}>{` · ${c.noShows} ${c.noShows === 1 ? "falta" : "faltas"}`}</Text> : null}
                  </Text>
                  <Text variant="small">{c.phone ? phoneToDisplay(c.phone) : (c.email ?? "")}</Text>
                </Pressable>
              ))}
              {query.trim().length >= 2 ? (
                <View style={{ gap: space.sm }}>
                  <Text variant="small">Cliente novo:</Text>
                  <TextField testID="na-new-name" label="Nome" value={newName || query} onChangeText={setNewName} />
                  <TextField testID="na-new-phone" label="WhatsApp (opcional)" value={newPhone} onChangeText={setNewPhone} keyboardType="phone-pad" inputMode="tel" placeholder="11 98888-7777" />
                </View>
              ) : null}
            </>
          )}
          <TextField testID="na-notes" label="Observação (opcional)" value={notes} onChangeText={setNotes} maxLength={500} />
        </Section>
      ) : null}

      {error ? <Banner tone="error" testID="na-error">{error}</Banner> : null}
      <Button testID="na-submit" label="Agendar" onPress={submit} loading={create.isPending} disabled={!startsAt} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  day: { width: 52, minHeight: 56, alignItems: "center", justifyContent: "center", borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, gap: 1 },
  dayOn: { backgroundColor: colors.cream, borderColor: colors.cream },
  slots: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  slot: { minWidth: 72, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, borderWidth: 1, borderColor: colors.lineStrong },
  slotOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  picked: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surfaceRaised },
  result: { padding: space.md, borderRadius: radius.md, backgroundColor: colors.surfaceRaised, gap: 2 },
});
