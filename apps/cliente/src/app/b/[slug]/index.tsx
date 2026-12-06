import { formatBRL, WEEKDAYS_SHORT, type PublicOrganization } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { addDays, dayLabel, dayNumber, saveReturnTo, todayIn, usePublicOrg, usePublicSlots, weekdayShort } from "@/features/booking";
import { authClient } from "@/lib/auth-client";
import { photoUrl } from "@/lib/config";
import { Avatar, Banner, Brand, Button, colors, fonts, Icon, IconButton, radius, Screen, space, Text, useIsWide } from "@/ui";

const ANY = "qualquer";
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
 * Página da barbearia (agendamento): serviços → profissional → dia e horário, todos à vista e
 * numerados. Celular: barra fixa embaixo com o resumo. Computador: duas colunas, com o resumo à
 * direita. A conta só é pedida na confirmação.
 */
export default function BookingPage() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const org = usePublicOrg(slug);
  const { data: session } = authClient.useSession();
  const wide = useIsWide();
  const o = org.data;
  const today = todayIn(o?.timezone);

  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [barber, setBarber] = useState<string>(ANY);
  const [date, setDate] = useState(today);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  useEffect(() => setDate(today), [today]);

  const able = (o?.barbers ?? []).filter((b) => serviceIds.every((s) => b.serviceIds.includes(s)));
  const barberId = barber !== ANY && able.some((b) => b.id === barber) ? barber : null;
  const slots = usePublicSlots(slug, { date, serviceIds, barberId });
  const days = useMemo(
    () => Array.from({ length: Math.min(o?.rules.maxBookingDaysAhead ?? 30, 60) + 1 }, (_, i) => addDays(today, i)),
    [today, o?.rules.maxBookingDaysAhead],
  );
  useEffect(() => setStartsAt(null), [date, barber, serviceIds]);

  const toggle = (id: string) => setServiceIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const chosen = (o?.services ?? []).filter((s) => serviceIds.includes(s.id));
  const total = chosen.reduce((n, s) => n + s.priceCents, 0);
  const picked = slots.data?.slots.find((s) => s.startsAt === startsAt);
  const endTime = picked && slots.data ? hhmm(minutes(picked.time) + slots.data.durationMinutes) : null;
  const who = barberId ? able.find((b) => b.id === barberId)?.displayName : null;

  async function next() {
    if (!startsAt) return;
    const path = `/b/${slug}/confirmar?s=${serviceIds.join(",")}&b=${barberId ?? ""}&t=${encodeURIComponent(startsAt)}`;
    if (session) return router.push(path as never);
    await saveReturnTo(path);
    router.push("/entrar");
  }
  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));

  if (org.isPending)
    return (
      <Screen>
        <Text>Carregando…</Text>
      </Screen>
    );
  if (!o) {
    return (
      <Screen>
        <IconButton icon="back" label="Voltar" testID="back" onPress={back} />
        <Text variant="display">Barbearia não encontrada</Text>
        <Text>Confira o link com a barbearia. Ela pode ainda não ter publicado a página de agendamento.</Text>
      </Screen>
    );
  }

  const address = addressOf(o);
  const todayHours = o.businessHours.filter((r) => r.weekday === weekdayOf(today));
  const openDays = [1, 2, 3, 4, 5, 6, 0]
    .map((d) => ({ d, rs: o.businessHours.filter((r) => r.weekday === d) }))
    .map((x) => ({ day: WEEKDAYS_SHORT[x.d], hours: x.rs.length ? x.rs.map((r) => `${r.start}–${r.end}`).join(", ") : "Fechado" }));
  const phoneDigits = o.phone?.replace(/\D/g, "");
  const cancelNote = o.rules.cancellationWindowMinutes
    ? `Dá para cancelar pelo app até ${o.rules.cancellationWindowMinutes >= 60 ? `${Math.round(o.rules.cancellationWindowMinutes / 60)} h` : `${o.rules.cancellationWindowMinutes} min`} antes.`
    : "Dá para cancelar pelo app até a hora.";

  // ------------------------------------------------------------ blocos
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

  const services = (
    <Step n={1} title="Serviços" hint="Pode escolher mais de um: são feitos em sequência.">
      {o.services.length === 0 ? <Text variant="small">Nenhum serviço disponível no momento.</Text> : null}
      <View style={[styles.grid, wide && { flexDirection: "row", flexWrap: "wrap" }]}>
        {o.services.map((s) => {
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
    </Step>
  );

  const professionals = (
    <Step n={2} title="Profissional" muted={!serviceIds.length}>
      {!serviceIds.length ? <Text variant="small">Escolha um serviço para ver quem atende.</Text> : null}
      {serviceIds.length && able.length === 0 ? <Text variant="small">Nenhum profissional faz todos esses serviços juntos. Tente tirar algum.</Text> : null}
      {serviceIds.length && able.length ? (
        <View style={styles.chips}>
          <Chip testID="barber-any" label="Qualquer profissional" on={barber === ANY || !barberId} onPress={() => setBarber(ANY)} />
          {able.map((b) => (
            <Chip key={b.id} testID={`barber-${b.displayName}`} label={b.displayName} photo={photoUrl(b.photoId)} on={barberId === b.id} onPress={() => setBarber(b.id)} />
          ))}
        </View>
      ) : null}
    </Step>
  );

  const ready = serviceIds.length > 0 && able.length > 0;
  const byPeriod = PERIODS.map((p, i) => ({
    label: p.label,
    items: (slots.data?.slots ?? []).filter((s) => minutes(s.time) < p.until && minutes(s.time) >= (i ? PERIODS[i - 1]!.until : 0)),
  })).filter((p) => p.items.length);

  const when = (
    <Step n={3} title="Dia e horário" muted={!ready}>
      {!ready ? <Text variant="small">Os horários livres aparecem depois de escolher o serviço.</Text> : null}
      {ready ? (
        <>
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
        </>
      ) : null}
    </Step>
  );

  const hoursCard = (
    <View style={styles.card} testID="hours">
      <Text style={{ fontWeight: "700", color: colors.text }}>Funcionamento</Text>
      {openDays.map((d) => (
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

  const summary = (
    <View style={styles.summary}>
      <Text style={styles.eyebrow}>Seu agendamento</Text>
      {picked ? (
        <View style={{ gap: 4 }}>
          <Text style={{ fontFamily: fonts.display, fontSize: 20, lineHeight: 26, color: colors.text }} testID="summary-when">
            {dayLabel(date)} · {picked.time}
          </Text>
          <Text variant="small" style={{ color: colors.textSoft }}>
            {who ? `com ${who}` : "com qualquer profissional"} · até {endTime}
          </Text>
        </View>
      ) : (
        <Text variant="small">{serviceIds.length ? "Escolha o dia e o horário." : "Escolha um ou mais serviços para começar."}</Text>
      )}
      {chosen.length ? (
        <View style={{ borderTopWidth: 1, borderColor: colors.line }}>
          {chosen.map((s) => (
            <View key={s.id} style={styles.line}>
              <Text style={{ color: colors.text }}>{s.name}</Text>
              <Text variant="small" style={{ color: colors.textSoft }}>
                {formatBRL(s.priceCents)}
              </Text>
            </View>
          ))}
          <View style={[styles.line, { borderBottomWidth: 0 }]}>
            <Text style={{ color: colors.text, fontWeight: "700" }}>Total</Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.text }}>{formatBRL(total)}</Text>
          </View>
        </View>
      ) : null}
      <Text variant="small">Pagamento na barbearia. {cancelNote}</Text>
      <Button testID="continue" label={startsAt ? "Continuar" : "Escolha um horário"} onPress={() => void next()} disabled={!startsAt} />
    </View>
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
          <Text style={{ color: colors.textSoft }}>‹ Voltar</Text>
        </Pressable>
        {hero}
        <View style={{ flexDirection: "row", gap: space.xl, alignItems: "flex-start" }}>
          <View style={{ flex: 1, minWidth: 0, gap: space.xl }}>
            {services}
            {professionals}
            {when}
          </View>
          <View style={[{ width: 340, gap: space.lg }, Platform.OS === "web" ? ({ position: "sticky", top: space.lg } as object) : null]}>
            {summary}
            {hoursCard}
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
          <IconButton icon="back" label="Voltar" testID="back" onPress={back} />
          <Text style={{ fontWeight: "700", color: colors.textSoft }} numberOfLines={1}>
            {o.name}
          </Text>
        </View>
        {hero}
        {services}
        {professionals}
        {when}
        {hoursCard}
        <View style={{ height: 112 }} />
      </Screen>
      {serviceIds.length ? (
        <View style={styles.bar}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="small" numberOfLines={1} testID="summary-when">
              {picked ? `${weekdayShort(date)} ${dayNumber(date)} · ${picked.time}${who ? ` · ${who}` : ""}` : chosen.map((s) => s.name).join(" + ")}
            </Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.text }}>{formatBRL(total)}</Text>
          </View>
          <Button testID="continue" label={startsAt ? "Continuar" : "Escolha um horário"} onPress={() => void next()} disabled={!startsAt} />
        </View>
      ) : null}
    </View>
  );
}

function Step({ n, title, hint, muted, children }: { n: number; title: string; hint?: string; muted?: boolean; children: ReactNode }) {
  return (
    <View style={{ gap: space.md, opacity: muted ? 0.7 : 1 }}>
      <View style={{ gap: 2 }}>
        <Text style={{ fontFamily: fonts.display, fontSize: 20, lineHeight: 26, color: colors.text }} role="heading">
          <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.muted }}>{n}. </Text>
          {title}
        </Text>
        {hint ? <Text variant="small">{hint}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function Chip({ label, on, onPress, testID, photo }: { label: string; on: boolean; onPress: () => void; testID?: string; photo?: string | null }) {
  const person = photo !== undefined;
  return (
    <Pressable testID={testID} role="radio" aria-checked={on} onPress={onPress} style={[styles.chip, person && styles.chipPerson, on && styles.chipOn]}>
      {person ? <Avatar name={label} size={34} uri={photo} tone={on ? "muted" : "cream"} /> : <Icon name="users" size={18} color={on ? colors.bg : colors.textSoft} />}
      <Text style={{ fontWeight: "600", fontSize: 14, color: on ? colors.bg : colors.text }}>{label}</Text>
    </Pressable>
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
  grid: { gap: space.sm },
  option: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.md + 2, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, minHeight: 64 },
  optionWide: { width: "49.3%" },
  optionOn: { borderColor: colors.accent, borderWidth: 2, backgroundColor: colors.accentSoft },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.lineStrong, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.lineStrong },
  chipPerson: { paddingLeft: 6 },
  chipOn: { backgroundColor: colors.cream, borderColor: colors.cream },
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
