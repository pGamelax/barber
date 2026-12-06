import { formatBRL, WEEKDAYS_SHORT, type PublicOrganization } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { addDays, dayLabel, dayNumber, saveReturnTo, todayIn, usePublicOrg, usePublicSlots, weekdayShort } from "@/features/booking";
import { StepHeader } from "@/features/StepHeader";
import { authClient } from "@/lib/auth-client";
import { photoUrl } from "@/lib/config";
import { Avatar, Banner, Brand, Button, colors, fonts, Icon, IconButton, radius, Screen, space, Text, useIsWide } from "@/ui";

const ANY = "qualquer";
const STEPS = ["Profissional", "Serviço", "Dia e horário", "Confirmar"] as const;
const PERIODS = [
  { label: "Manhã", until: 12 * 60 },
  { label: "Tarde", until: 18 * 60 },
  { label: "Noite", until: 24 * 60 },
];
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

function addressOf(o: PublicOrganization) {
  return [o.addressLine && `${o.addressLine}${o.addressNumber ? `, ${o.addressNumber}` : ""}`, o.district, o.city && `${o.city}${o.state ? `/${o.state}` : ""}`]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Agendamento em passos: 1. profissional → 2. serviço → 3. dia e horário → 4. confirmar (tela
 * seguinte). Um passo por vez; no computador o resumo fica fixo à direita. A conta só é pedida
 * na confirmação.
 */
export default function BookingPage() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const org = usePublicOrg(slug);
  const { data: session } = authClient.useSession();
  const wide = useIsWide();
  const o = org.data;
  const today = todayIn(o?.timezone);

  const [step, setStep] = useState(0);
  const [barber, setBarber] = useState<string | null>(null);
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [date, setDate] = useState(today);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  useEffect(() => setDate(today), [today]);

  const barbers = o?.barbers ?? [];
  const chosenBarber = barber && barber !== ANY ? barbers.find((b) => b.id === barber) : undefined;
  // Serviços que o profissional escolhido faz; "qualquer um": todos os que alguém faz.
  const offered = (o?.services ?? []).filter((s) => (chosenBarber ? chosenBarber.serviceIds.includes(s.id) : barbers.some((b) => b.serviceIds.includes(s.id))));
  const able = barbers.filter((b) => serviceIds.every((s) => b.serviceIds.includes(s)));
  const barberId = chosenBarber?.id ?? null;
  const slots = usePublicSlots(slug, { date, serviceIds: step >= 2 ? serviceIds : [], barberId });
  const days = useMemo(
    () => Array.from({ length: Math.min(o?.rules.maxBookingDaysAhead ?? 30, 60) + 1 }, (_, i) => addDays(today, i)),
    [today, o?.rules.maxBookingDaysAhead],
  );
  useEffect(() => setStartsAt(null), [date, barber, serviceIds]);

  const chosen = (o?.services ?? []).filter((s) => serviceIds.includes(s.id));
  const total = chosen.reduce((n, s) => n + s.priceCents, 0);
  const picked = slots.data?.slots.find((s) => s.startsAt === startsAt);
  const endTime = picked && slots.data ? hhmm(minutes(picked.time) + slots.data.durationMinutes) : null;

  function pickBarber(id: string) {
    setBarber(id);
    // Mantém só os serviços que o novo profissional faz.
    const b = barbers.find((x) => x.id === id);
    if (b) setServiceIds((cur) => cur.filter((s) => b.serviceIds.includes(s)));
    setStep(1);
  }
  const toggle = (id: string) => setServiceIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  async function confirm() {
    if (!startsAt) return;
    const path = `/b/${slug}/confirmar?s=${serviceIds.join(",")}&b=${barberId ?? ""}&t=${encodeURIComponent(startsAt)}`;
    if (session) return router.push(path as never);
    await saveReturnTo(path);
    router.push("/entrar");
  }
  const leave = () => (router.canGoBack() ? router.back() : router.replace("/"));
  const back = () => (step > 0 ? setStep(step - 1) : leave());

  if (org.isPending)
    return (
      <Screen>
        <Text>Carregando…</Text>
      </Screen>
    );
  if (!o) {
    return (
      <Screen>
        <IconButton icon="back" label="Voltar" testID="back" onPress={leave} />
        <Text variant="display">Barbearia não encontrada</Text>
        <Text>Confira o link com a barbearia. Ela pode ainda não ter publicado a página de agendamento.</Text>
      </Screen>
    );
  }

  const address = addressOf(o);
  const todayHours = o.businessHours.filter((r) => r.weekday === weekdayOf(today));
  const openDays = [1, 2, 3, 4, 5, 6, 0]
    .map((d) => ({ d, rs: o.businessHours.filter((r) => r.weekday === d) }))
    .map((x) => ({ day: WEEKDAYS_SHORT[x.d] ?? "", hours: x.rs.length ? x.rs.map((r) => `${r.start}–${r.end}`).join(", ") : "Fechado" }));
  const phoneDigits = o.phone?.replace(/\D/g, "");
  const cancelNote = o.rules.cancellationWindowMinutes
    ? `Dá para cancelar pelo app até ${o.rules.cancellationWindowMinutes >= 60 ? `${Math.round(o.rules.cancellationWindowMinutes / 60)} h` : `${o.rules.cancellationWindowMinutes} min`} antes.`
    : "Dá para cancelar pelo app até a hora.";
  const whoLabel = barber === null ? null : chosenBarber ? chosenBarber.displayName : "Qualquer profissional";

  // ------------------------------------------------------------ topo da barbearia (passo 1)
  const hero = (
    <View style={[styles.hero, wide && styles.heroWide]}>
      <View style={{ flex: wide ? 1 : undefined, gap: 6 }}>
        <Text style={styles.heroEyebrow}>Agende seu horário</Text>
        <Text style={[styles.heroTitle, wide && { fontSize: 40, lineHeight: 44 }]} testID="org-name">
          {o.name}
        </Text>
        {o.description ? <Text style={styles.heroText}>{o.description}</Text> : null}
        {address ? <Text style={styles.heroText}>{address}</Text> : null}
        <Text style={styles.heroText}>
          {todayHours.length ? (
            <>
              <Text style={[styles.heroText, { fontWeight: "700", color: colors.bg }]}>Aberto hoje</Text> · {todayHours.map((r) => `${r.start} às ${r.end}`).join(", ")}
            </>
          ) : (
            "Fechado hoje"
          )}
        </Text>
      </View>
      <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
        {phoneDigits ? (
          <Pressable role="link" testID="whatsapp" onPress={() => void Linking.openURL(`https://wa.me/${phoneDigits}`)} style={[styles.heroBtn, styles.heroBtnDark]}>
            <Text style={{ color: colors.accent, fontWeight: "700" }}>WhatsApp</Text>
          </Pressable>
        ) : null}
        {address ? (
          <Pressable
            role="link"
            testID="directions"
            onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${o.name}, ${address}`)}`)}
            style={styles.heroBtn}
          >
            <Text style={{ color: colors.bg, fontWeight: "700" }}>Como chegar</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  // ------------------------------------------------------------ passo 1: profissional
  const stepBarber = (
    <View style={[styles.list, wide && styles.listWide]}>
      <BarberCard testID="barber-any" name="Qualquer profissional" hint="Primeiro horário livre, com quem estiver disponível" on={barber === ANY} onPress={() => pickBarber(ANY)} />
      {barbers.map((b) => (
        <BarberCard
          key={b.id}
          testID={`barber-${b.displayName}`}
          name={b.displayName}
          hint={b.bio || `${b.serviceIds.length} ${b.serviceIds.length === 1 ? "serviço" : "serviços"}`}
          photo={photoUrl(b.photoId)}
          on={barber === b.id}
          onPress={() => pickBarber(b.id)}
        />
      ))}
    </View>
  );

  // ------------------------------------------------------------ passo 2: serviço
  const stepService = (
    <View style={{ gap: space.md }}>
      <Text variant="small">Pode escolher mais de um: são feitos em sequência{chosenBarber ? `, com ${chosenBarber.displayName}` : ""}.</Text>
      {offered.length === 0 ? <Text variant="small">Nenhum serviço disponível no momento.</Text> : null}
      <View style={[styles.list, wide && styles.listWide]}>
        {offered.map((s) => {
          const on = serviceIds.includes(s.id);
          return (
            <Pressable
              key={s.id}
              testID={`svc-${s.name}`}
              role="checkbox"
              aria-checked={on}
              onPress={() => toggle(s.id)}
              style={({ pressed }) => [styles.option, wide && styles.optionWide, on && styles.optionOn, pressed && !on && { backgroundColor: colors.surfaceRaised }]}
            >
              <View style={[styles.box, on && styles.boxOn]}>{on ? <Icon name="check" size={14} color={colors.onAccent} strokeWidth={3} /> : null}</View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontWeight: "700", fontSize: 15, color: colors.text }}>{s.name}</Text>
                <Text variant="small" numberOfLines={2}>
                  {s.durationMinutes} min{s.description ? ` · ${s.description}` : ""}
                </Text>
              </View>
              <Text style={{ fontFamily: fonts.display, fontSize: 16, color: colors.text }}>{formatBRL(s.priceCents)}</Text>
            </Pressable>
          );
        })}
      </View>
      {serviceIds.length && able.length === 0 ? <Banner tone="info">Ninguém faz todos esses serviços juntos. Tire algum ou escolha outro profissional.</Banner> : null}
    </View>
  );

  // ------------------------------------------------------------ passo 3: dia e horário
  const byPeriod = PERIODS.map((p, i) => ({
    label: p.label,
    items: (slots.data?.slots ?? []).filter((s) => minutes(s.time) < p.until && minutes(s.time) >= (i ? PERIODS[i - 1]!.until : 0)),
  })).filter((p) => p.items.length);
  const stepWhen = (
    <View style={{ gap: space.md }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {days.map((d) => {
          const on = d === date;
          return (
            <Pressable key={d} testID={`day-${d}`} role="radio" aria-checked={on} aria-label={dayLabel(d)} onPress={() => setDate(d)} style={[styles.day, on && styles.dayOn]}>
              <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.5, textTransform: "uppercase", color: on ? "#4A463F" : colors.muted }}>{d === today ? "hoje" : weekdayShort(d)}</Text>
              <Text style={{ fontFamily: fonts.display, fontSize: 20, color: on ? colors.bg : colors.text }}>{dayNumber(d)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Text variant="small" style={{ color: colors.text, fontWeight: "600" }}>
        {dayLabel(date)}
      </Text>
      {slots.isPending ? <Text variant="small">Buscando horários…</Text> : null}
      {slots.error ? <Banner tone="error">{slots.error.message}</Banner> : null}
      {slots.data && slots.data.slots.length === 0 ? <Text variant="small">Sem horário livre neste dia. Tente outro.</Text> : null}
      {byPeriod.map((p) => (
        <View key={p.label} style={{ gap: space.sm }}>
          <Text variant="label" style={{ color: colors.textSoft }}>
            {p.label}
          </Text>
          <View style={styles.slots}>
            {p.items.map((s) => {
              const on = s.startsAt === startsAt;
              return (
                <Pressable
                  key={s.startsAt}
                  testID={`slot-${s.time}`}
                  role="radio"
                  aria-checked={on}
                  onPress={() => setStartsAt(s.startsAt)}
                  style={[styles.slot, { width: wide ? "15.4%" : "22.8%" }, on && styles.slotOn]}
                >
                  <Text style={{ fontWeight: "700", fontSize: 15, color: on ? colors.onAccent : colors.text }}>{s.time}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );

  // Ação do passo atual (o passo 1 avança ao escolher).
  const action =
    step === 1
      ? { testID: "step-next", label: serviceIds.length ? "Escolher horário" : "Escolha um serviço", onPress: () => setStep(2), disabled: !serviceIds.length || !able.length }
      : step === 2
        ? { testID: "continue", label: startsAt ? "Continuar" : "Escolha um horário", onPress: () => void confirm(), disabled: !startsAt }
        : null;

  const header = <StepHeader step={step + 1} total={STEPS.length} title={STEPS[step]!} />;
  const content = step === 0 ? stepBarber : step === 1 ? stepService : stepWhen;

  const summaryRows = (
    <>
      {whoLabel ? <SummaryRow label="Profissional" value={whoLabel} onEdit={step > 0 ? () => setStep(0) : undefined} /> : null}
      {chosen.length ? <SummaryRow label={chosen.length > 1 ? "Serviços" : "Serviço"} value={chosen.map((s) => s.name).join(" + ")} onEdit={step > 1 ? () => setStep(1) : undefined} /> : null}
      {picked ? <SummaryRow label="Quando" value={`${dayLabel(date)} · ${picked.time}–${endTime}`} /> : null}
    </>
  );

  // ------------------------------------------------------------ computador
  if (wide) {
    return (
      <Screen width="wide">
        <View style={styles.webTop}>
          <Brand />
          <View style={{ flexDirection: "row", gap: space.lg, alignItems: "center" }}>
            <Pressable role="link" onPress={() => router.push("/")}>
              <Text style={{ color: colors.textSoft }}>Perto de você</Text>
            </Pressable>
            <Pressable role="link" onPress={() => router.push("/horarios" as never)}>
              <Text style={{ color: colors.textSoft }}>Meus horários</Text>
            </Pressable>
            {!session ? <Button variant="secondary" label="Entrar" onPress={() => router.push("/entrar")} /> : null}
          </View>
        </View>
        <Pressable role="link" testID="back" onPress={back} style={{ alignSelf: "flex-start" }}>
          <Text style={{ color: colors.textSoft }}>‹ {step > 0 ? STEPS[step - 1] : "Voltar"}</Text>
        </Pressable>
        {step === 0 ? hero : <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.textSoft }}>{o.name}</Text>}
        <View style={{ flexDirection: "row", gap: space.xl, alignItems: "flex-start" }}>
          <View style={{ flex: 1, minWidth: 0, gap: space.lg }}>
            {header}
            {content}
          </View>
          <View style={[{ width: 340, gap: space.lg }, Platform.OS === "web" ? ({ position: "sticky", top: space.lg } as object) : null]}>
            <View style={styles.summary}>
              <Text style={styles.eyebrow}>Seu agendamento</Text>
              {whoLabel ? summaryRows : <Text variant="small">Comece escolhendo quem vai atender.</Text>}
              {chosen.length ? (
                <View style={[styles.line, { borderTopWidth: 1, borderBottomWidth: 0 }]}>
                  <Text style={{ color: colors.text, fontWeight: "700" }}>Total</Text>
                  <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.text }}>{formatBRL(total)}</Text>
                </View>
              ) : null}
              <Text variant="small">Pagamento na barbearia. {cancelNote}</Text>
              {action ? <Button {...action} /> : null}
            </View>
            <HoursCard rows={openDays} />
          </View>
        </View>
      </Screen>
    );
  }

  // ------------------------------------------------------------ celular
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <IconButton icon="back" label={step > 0 ? `Voltar para ${STEPS[step - 1]}` : "Voltar"} testID="back" onPress={back} />
          <Text style={{ fontWeight: "700", color: colors.textSoft, flex: 1 }} numberOfLines={1}>
            {o.name}
          </Text>
        </View>
        {step === 0 ? hero : null}
        {header}
        {step > 0 ? <View style={styles.card}>{summaryRows}</View> : null}
        {content}
        {step === 0 ? <HoursCard rows={openDays} /> : null}
        <View style={{ height: action ? 112 : 24 }} />
      </Screen>
      {action ? (
        <View style={styles.bar}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="small" numberOfLines={1} testID="summary-when">
              {picked ? `${weekdayShort(date)} ${dayNumber(date)} · ${picked.time}` : chosen.length ? chosen.map((s) => s.name).join(" + ") : (whoLabel ?? "")}
            </Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.text }}>{formatBRL(total)}</Text>
          </View>
          <Button {...action} />
        </View>
      ) : null}
    </View>
  );
}

function BarberCard({ name, hint, photo, on, onPress, testID }: { name: string; hint: string; photo?: string | null; on: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable
      testID={testID}
      role="radio"
      aria-checked={on}
      onPress={onPress}
      style={({ pressed }) => [styles.option, styles.barberCard, on && styles.optionOn, pressed && !on && { backgroundColor: colors.surfaceRaised }]}
    >
      {photo !== undefined ? (
        <Avatar name={name} size={52} uri={photo} />
      ) : (
        <View style={styles.anyIcon}>
          <Icon name="users" size={24} color={colors.text} />
        </View>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontWeight: "700", fontSize: 16, color: colors.text }}>{name}</Text>
        <Text variant="small" numberOfLines={2}>
          {hint}
        </Text>
      </View>
      <Icon name="chevron" size={18} color={colors.muted} />
    </Pressable>
  );
}

function SummaryRow({ label, value, onEdit }: { label: string; value: string; onEdit?: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
      <View style={{ flex: 1, gap: 1 }}>
        <Text variant="small" style={{ fontSize: 12, lineHeight: 16 }}>
          {label}
        </Text>
        <Text style={{ color: colors.text, fontWeight: "600" }}>{value}</Text>
      </View>
      {onEdit ? (
        <Pressable role="button" aria-label={`Trocar ${label.toLowerCase()}`} onPress={onEdit} style={{ minHeight: 36, justifyContent: "center", paddingHorizontal: 6 }}>
          <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 13 }}>Trocar</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function HoursCard({ rows }: { rows: { day: string; hours: string }[] }): ReactNode {
  return (
    <View style={styles.card} testID="hours">
      <Text style={{ fontWeight: "700", color: colors.text }}>Funcionamento</Text>
      {rows.map((d) => (
        <View key={d.day} style={{ flexDirection: "row", justifyContent: "space-between", gap: space.md }}>
          <Text variant="small" style={{ color: colors.textSoft }}>
            {d.day}
          </Text>
          <Text variant="small" style={{ color: d.hours === "Fechado" ? colors.muted : colors.textSoft }}>
            {d.hours}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  webTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: space.md, borderBottomWidth: 1, borderColor: colors.line },
  hero: { backgroundColor: colors.cream, borderRadius: radius.xl, padding: space.xl - 4, gap: space.md },
  heroWide: { flexDirection: "row", alignItems: "flex-end", padding: space.xxl, gap: space.xl },
  heroEyebrow: { fontSize: 12, fontWeight: "700", letterSpacing: 1.4, textTransform: "uppercase", color: "#4A463F" },
  heroTitle: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, color: colors.bg },
  heroText: { fontSize: 14, lineHeight: 20, color: "#4A463F" },
  heroBtn: { minHeight: 44, paddingHorizontal: space.lg, borderRadius: radius.md, borderWidth: 1, borderColor: colors.bg, alignItems: "center", justifyContent: "center" },
  heroBtnDark: { backgroundColor: colors.bg },
  list: { gap: space.sm },
  listWide: { flexDirection: "row", flexWrap: "wrap" },
  option: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.md + 2, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, minHeight: 64 },
  optionWide: { width: "49.3%" },
  optionOn: { borderColor: colors.accent, borderWidth: 2, backgroundColor: colors.accentSoft },
  barberCard: { minHeight: 76, width: "100%", ...(Platform.OS === "web" ? { maxWidth: 520 } : null) },
  anyIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.surfaceRaised, alignItems: "center", justifyContent: "center" },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.lineStrong, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  day: { width: 56, minHeight: 64, alignItems: "center", justifyContent: "center", borderRadius: radius.md + 2, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, gap: 2 },
  dayOn: { backgroundColor: colors.cream, borderColor: colors.cream },
  slots: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  slot: { minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  slotOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  card: { gap: space.sm, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  summary: { gap: space.md, padding: space.xl - 2, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  eyebrow: { fontSize: 12, fontWeight: "700", letterSpacing: 1.6, textTransform: "uppercase", color: colors.accent },
  line: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.line },
  bar: {
    position: "absolute",
    left: space.lg,
    right: space.lg,
    bottom: space.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    paddingLeft: space.lg,
    borderRadius: radius.xl,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.line,
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 8,
  },
});
