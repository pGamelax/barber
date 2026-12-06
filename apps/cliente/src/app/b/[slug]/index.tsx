import { formatBRL, WEEKDAYS_SHORT } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import {
  addDays,
  dayLabel,
  dayNumber,
  saveReturnTo,
  todayIn,
  usePublicOrg,
  usePublicSlots,
  weekdayShort,
} from "@/features/booking";
import { authClient } from "@/lib/auth-client";
import { photoUrl } from "@/lib/config";
import { phoneToDisplay } from "@/lib/format";
import {
  Avatar,
  Banner,
  Button,
  Icon,
  IconButton,
  Screen,
  Section,
  Text,
  colors,
  fonts,
  radius,
  space,
} from "@/ui";

const ANY = "qualquer";

/** Página da barbearia: serviço → profissional → dia → horário. A conta só na confirmação. */
export default function BookingPage() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const org = usePublicOrg(slug);
  const { data: session } = authClient.useSession();
  const o = org.data;
  const today = todayIn(o?.timezone);

  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [barber, setBarber] = useState<string>(ANY);
  const [date, setDate] = useState(today);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  useEffect(() => setDate(today), [today]);

  const able = (o?.barbers ?? []).filter((b) =>
    serviceIds.every((s) => b.serviceIds.includes(s)),
  );
  const barberId =
    barber !== ANY && able.some((b) => b.id === barber) ? barber : null;
  const slots = usePublicSlots(slug, { date, serviceIds, barberId });
  const days = useMemo(
    () =>
      Array.from(
        { length: Math.min(o?.rules.maxBookingDaysAhead ?? 30, 60) + 1 },
        (_, i) => addDays(today, i),
      ),
    [today, o?.rules.maxBookingDaysAhead],
  );
  useEffect(() => setStartsAt(null), [date, barber, serviceIds]);

  const toggle = (id: string) =>
    setServiceIds((cur) =>
      cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id],
    );
  const chosen = (o?.services ?? []).filter((s) => serviceIds.includes(s.id));
  const total = chosen.reduce((n, s) => n + s.priceCents, 0);

  async function next() {
    if (!startsAt) return;
    const path = `/b/${slug}/confirmar?s=${serviceIds.join(",")}&b=${barberId ?? ""}&t=${encodeURIComponent(startsAt)}`;
    if (session) return router.push(path as never);
    await saveReturnTo(path);
    router.push("/entrar");
  }

  if (org.isPending)
    return (
      <Screen>
        <Text>Carregando…</Text>
      </Screen>
    );
  if (!o) {
    return (
      <Screen>
        <Text variant="display">Barbearia não encontrada</Text>
        <Text>
          Confira o link com a barbearia. Ela pode ainda não ter publicado a
          página de agendamento.
        </Text>
      </Screen>
    );
  }

  const address = [
    o.addressLine &&
      `${o.addressLine}${o.addressNumber ? `, ${o.addressNumber}` : ""}`,
    o.district,
    o.city && `${o.city}${o.state ? `/${o.state}` : ""}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const openDays = [1, 2, 3, 4, 5, 6, 0]
    .map((d) => ({ d, rs: o.businessHours.filter((r) => r.weekday === d) }))
    .filter((x) => x.rs.length)
    .map(
      (x) =>
        `${WEEKDAYS_SHORT[x.d]} ${x.rs.map((r) => `${r.start}–${r.end}`).join(", ")}`,
    );

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <IconButton
          icon="back"
          label="Voltar"
          testID="back"
          onPress={() =>
            router.canGoBack() ? router.back() : router.replace("/")
          }
        />
        <View style={styles.hero}>
          <Text style={styles.heroEyebrow}>Agende seu horário</Text>
          <Text style={styles.heroTitle} testID="org-name">
            {o.name}
          </Text>
          {o.description ? (
            <Text style={styles.heroText}>{o.description}</Text>
          ) : null}
          {address ? <Text style={styles.heroText}>{address}</Text> : null}
          {o.phone ? (
            <Text style={styles.heroText}>{phoneToDisplay(o.phone)}</Text>
          ) : null}
        </View>

        <Section
          title="1. Serviço"
          description="Pode escolher mais de um: eles são feitos em sequência."
        >
          {o.services.length === 0 ? (
            <Text variant="small">Nenhum serviço disponível no momento.</Text>
          ) : null}
          {o.services.map((s) => {
            const on = serviceIds.includes(s.id);
            return (
              <Pressable
                key={s.id}
                testID={`svc-${s.name}`}
                role="checkbox"
                aria-checked={on}
                onPress={() => toggle(s.id)}
                style={[styles.option, on && styles.optionOn]}
              >
                <View style={[styles.check, on && styles.checkOn]}>
                  {on ? (
                    <Icon
                      name="check"
                      size={14}
                      color={colors.onAccent}
                      strokeWidth={3}
                    />
                  ) : null}
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    style={{
                      fontWeight: "700",
                      fontSize: 15,
                      color: colors.text,
                    }}
                  >
                    {s.name}
                  </Text>
                  <Text variant="small">
                    {s.durationMinutes} min
                    {s.description ? ` · ${s.description}` : ""}
                  </Text>
                </View>
                <Text
                  style={{
                    fontFamily: fonts.display,
                    fontSize: 16,
                    color: colors.text,
                  }}
                >
                  {formatBRL(s.priceCents)}
                </Text>
              </Pressable>
            );
          })}
        </Section>

        {serviceIds.length ? (
          <Section title="2. Profissional">
            {able.length === 0 ? (
              <Text variant="small">
                Nenhum profissional faz todos esses serviços juntos. Tente tirar
                algum.
              </Text>
            ) : null}
            <View style={styles.chips}>
              {able.length ? (
                <Chip
                  testID="barber-any"
                  label="Qualquer profissional"
                  on={barber === ANY || !barberId}
                  onPress={() => setBarber(ANY)}
                />
              ) : null}
              {able.map((b) => (
                <Chip
                  key={b.id}
                  testID={`barber-${b.displayName}`}
                  label={b.displayName}
                  photo={photoUrl(b.photoId)}
                  on={barberId === b.id}
                  onPress={() => setBarber(b.id)}
                />
              ))}
            </View>
          </Section>
        ) : null}

        {serviceIds.length && able.length ? (
          <Section title="3. Dia e horário">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}
            >
              {days.map((d) => {
                const on = d === date;
                return (
                  <Pressable
                    key={d}
                    testID={`day-${d}`}
                    role="radio"
                    aria-checked={on}
                    aria-label={dayLabel(d)}
                    onPress={() => setDate(d)}
                    style={[styles.day, on && styles.dayOn]}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: "600",
                        color: on ? colors.bg : colors.muted,
                        textTransform: "capitalize",
                      }}
                    >
                      {d === today ? "hoje" : weekdayShort(d)}
                    </Text>
                    <Text
                      style={{
                        fontFamily: fonts.display,
                        fontSize: 17,
                        color: on ? colors.bg : colors.text,
                      }}
                    >
                      {dayNumber(d)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Text variant="small" style={{ color: colors.text }}>
              {dayLabel(date)}
            </Text>
            {slots.isPending ? (
              <Text variant="small">Buscando horários…</Text>
            ) : null}
            {slots.error ? (
              <Banner tone="error">{slots.error.message}</Banner>
            ) : null}
            {slots.data && slots.data.slots.length === 0 ? (
              <Text variant="small">
                Sem horário livre neste dia. Tente outro.
              </Text>
            ) : null}
            <View style={styles.chips}>
              {slots.data?.slots.map((s) => (
                <Pressable
                  key={s.startsAt}
                  testID={`slot-${s.time}`}
                  role="radio"
                  aria-checked={s.startsAt === startsAt}
                  onPress={() => setStartsAt(s.startsAt)}
                  style={[
                    styles.slot,
                    s.startsAt === startsAt && styles.slotOn,
                  ]}
                >
                  <Text
                    style={{
                      fontWeight: "700",
                      fontSize: 14,
                      color:
                        s.startsAt === startsAt ? colors.onAccent : colors.text,
                    }}
                  >
                    {s.time}
                  </Text>
                </Pressable>
              ))}
            </View>
          </Section>
        ) : null}

        {openDays.length ? (
          <Text variant="small" testID="hours">
            Horário: {openDays.join(" · ")}
          </Text>
        ) : null}
        <View style={{ height: 96 }} />
      </Screen>
      {serviceIds.length ? (
        <View style={styles.bar}>
          <View style={{ flex: 1 }}>
            <Text variant="small">{chosen.map((s) => s.name).join(" + ")}</Text>
            <Text
              style={{
                fontFamily: fonts.display,
                fontSize: 18,
                color: colors.text,
              }}
            >
              {formatBRL(total)}
            </Text>
          </View>
          <Button
            testID="continue"
            label={startsAt ? "Continuar" : "Escolha um horário"}
            onPress={() => void next()}
            disabled={!startsAt}
          />
        </View>
      ) : null}
    </View>
  );
}

function Chip({
  label,
  on,
  onPress,
  testID,
  photo,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  testID?: string;
  /** Profissional: foto (ou iniciais) ao lado do nome. */
  photo?: string | null;
}) {
  return (
    <Pressable
      testID={testID}
      role="radio"
      aria-checked={on}
      onPress={onPress}
      style={[
        styles.chip,
        on && styles.chipOn,
        photo !== undefined && styles.chipPerson,
      ]}
    >
      {photo !== undefined ? (
        <Avatar
          name={label}
          size={32}
          uri={photo}
          tone={on ? "muted" : "cream"}
        />
      ) : null}
      <Text
        style={{
          fontWeight: "600",
          fontSize: 14,
          color: on ? colors.bg : colors.text,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: colors.cream,
    borderRadius: radius.xl,
    padding: space.xl - 4,
    gap: 6,
  },
  heroEyebrow: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
    color: "#4A463F",
  },
  heroTitle: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 36,
    color: colors.bg,
  },
  heroText: { fontSize: 14, lineHeight: 20, color: "#4A463F" },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    minHeight: 60,
  },
  optionOn: {
    borderColor: colors.accent,
    backgroundColor: colors.surfaceRaised,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.lineStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  checkOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: 40,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    justifyContent: "center",
  },
  chipPerson: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 4,
    minHeight: 44,
  },
  chipOn: { backgroundColor: colors.cream, borderColor: colors.cream },
  day: {
    width: 52,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 1,
  },
  dayOn: { backgroundColor: colors.cream, borderColor: colors.cream },
  slot: {
    minWidth: 72,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.lineStrong,
  },
  slotOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  bar: {
    position: "absolute",
    left: space.lg,
    right: space.lg,
    bottom: space.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radius.xl,
    backgroundColor: colors.surfaceRaised,
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 8,
  },
});
