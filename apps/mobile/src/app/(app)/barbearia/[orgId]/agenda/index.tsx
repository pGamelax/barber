import { APPOINTMENT_STATUS_LABEL, formatBRL, type AgendaAppointment, type AgendaBarber } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { photoUrl } from "@/lib/config";
import { useContext, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { addDays, dayLabel, dayNumber, todayIn, useAgenda, weekdayShort, weekStart } from "@/features/agenda";
import { useOrganization } from "@/features/organizations";
import { Avatar, Banner, colors, Fab, fonts, Icon, IconButton, radius, Screen, ScreenHeader, space, TabBarInsetContext, Tag, Text, LoadError } from "@/ui";

type Entry = { kind: "appt"; at: string; a: AgendaAppointment } | { kind: "free"; at: string; start: string; end: string };

/** Agenda do dia (ADR-041): por profissional, com atendimentos e trechos livres. */
export default function Agenda() {
  const params = useLocalSearchParams<{ orgId: string; data?: string }>();
  const { orgId } = params;
  const org = useOrganization(orgId);
  const tz = org.data?.timezone;
  const today = todayIn(tz);
  const [date, setDate] = useState(params.data ?? today);
  const [only, setOnly] = useState<string | null>(null);
  const agenda = useAgenda(orgId, date);
  const tabInset = useContext(TabBarInsetContext);
  useEffect(() => {
    if (params.data) setDate(params.data);
  }, [params.data]);

  const a = agenda.data;
  const barbers = (a?.barbers ?? []).filter((b) => !only || b.id === only);
  const monday = weekStart(date);
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const newAppt = (barberId?: string, time?: string) =>
    router.push(`/barbearia/${orgId}/agenda/novo?data=${date}${barberId ? `&barberId=${barberId}` : ""}${time ? `&hora=${time}` : ""}` as never);

  return (
    <View style={{ flex: 1 }}>
      <Screen width="wide">
        <ScreenHeader
          title="Agenda"
          eyebrow={org.data?.name}
          right={date !== today ? <Pressable testID="go-today" role="button" onPress={() => setDate(today)} style={styles.todayBtn}><Text style={{ color: colors.text, fontWeight: "700", fontSize: 13 }}>Hoje</Text></Pressable> : null}
        />

        <View style={styles.dayNav}>
          <IconButton icon="back" label="Semana anterior" onPress={() => setDate(addDays(date, -7))} testID="week-prev" />
          <View style={styles.week} role="tablist" aria-label="Dias da semana">
            {week.map((d) => {
              const on = d === date;
              return (
                <Pressable key={d} testID={`day-${d}`} role="tab" aria-selected={on} aria-label={dayLabel(d)} onPress={() => setDate(d)} style={[styles.dayChip, on && styles.dayChipOn]}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: on ? colors.bg : colors.muted, textTransform: "capitalize" }}>{weekdayShort(d)}</Text>
                  <Text style={{ fontFamily: fonts.display, fontSize: 17, color: on ? colors.bg : d === today ? colors.accent : colors.text }}>{dayNumber(d)}</Text>
                </Pressable>
              );
            })}
          </View>
          <IconButton icon="chevron" label="Próxima semana" onPress={() => setDate(addDays(date, 7))} testID="week-next" />
        </View>
        <Text variant="title" testID="agenda-date">
          {date === today ? `Hoje, ${dayLabel(date).toLowerCase()}` : dayLabel(date)}
        </Text>

        {a && a.barbers.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
            {[{ id: null as string | null, displayName: "Todos" }, ...a.barbers].map((b) => {
              const on = only === b.id;
              return (
                <Pressable key={b.id ?? "all"} testID={`filter-${b.displayName}`} role="radio" aria-checked={on} onPress={() => setOnly(b.id)} style={[styles.filter, on && styles.filterOn]}>
                  <Text style={{ fontWeight: "600", fontSize: 13, color: on ? colors.bg : colors.text }}>{b.displayName}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {agenda.isError ? <LoadError error={agenda.error} fallback="Não foi possível carregar a agenda." onRetry={() => void agenda.refetch()} /> : null}
        {agenda.isPending ? <Text>Carregando…</Text> : null}
        {a && a.barbers.length === 0 ? (
          <Banner tone="info">Nenhum profissional ativo{a.canCreate ? ". Cadastre a equipe em Equipe." : " com agenda para você."}</Banner>
        ) : null}

        <View style={styles.columns}>
          {barbers.map((b) => (
            <BarberDay key={b.id} b={b} showName={(a?.barbers.length ?? 0) > 1} onOpen={(ap) => router.push(`/barbearia/${orgId}/agenda/${ap.id}?data=${date}` as never)} onFree={a?.canCreate ? (start) => newAppt(b.id, start) : undefined} />
          ))}
        </View>
        {a?.canCreate ? <View style={{ height: 64 }} /> : null}
      </Screen>
      {a?.canCreate ? (
        <View style={[styles.fab, { bottom: tabInset + space.lg }]} pointerEvents="box-none">
          <Fab testID="new-appointment" label="Agendar" onPress={() => newAppt(only ?? undefined)} />
        </View>
      ) : null}
    </View>
  );
}

function BarberDay({ b, showName, onOpen, onFree }: { b: AgendaBarber; showName: boolean; onOpen: (a: AgendaAppointment) => void; onFree?: (start: string) => void }) {
  const entries: Entry[] = [
    ...b.appointments.map((a) => ({ kind: "appt" as const, at: a.startTime, a })),
    ...b.free.map((f) => ({ kind: "free" as const, at: f.start, start: f.start, end: f.end })),
  ].sort((x, y) => x.at.localeCompare(y.at) || (x.kind === "appt" ? -1 : 1));
  const active = b.appointments.filter((a) => a.status !== "cancelled" && a.status !== "no_show");

  return (
    <View style={styles.column} testID={`agenda-${b.displayName}`}>
      {showName ? (
        <View style={styles.colHead}>
          <Avatar name={b.displayName} size={32} uri={photoUrl(b.photoId)} />
          <Text style={{ fontWeight: "700", fontSize: 15, color: colors.text, flex: 1 }}>
            {b.displayName}
            {b.isMe ? " · você" : ""}
          </Text>
          <Text variant="small">{active.length ? `${active.length} ${active.length === 1 ? "horário" : "horários"}` : ""}</Text>
        </View>
      ) : null}
      {b.offReason ? (
        <View style={styles.off}>
          <Text style={{ fontWeight: "600", color: colors.text }}>{b.offReason}</Text>
          <Text variant="small">Sem atendimento neste dia.</Text>
        </View>
      ) : b.working.length === 0 && b.appointments.length === 0 ? (
        <View style={styles.off}>
          <Text variant="small">Não atende neste dia.</Text>
        </View>
      ) : null}
      {entries.map((e) =>
        e.kind === "appt" ? (
          <Pressable
            key={e.a.id}
            testID={`appt-${e.a.customer.name}-${e.a.startTime}`}
            role="button"
            aria-label={`${e.a.startTime} ${e.a.customer.name}`}
            onPress={() => onOpen(e.a)}
            style={({ pressed }) => [styles.appt, (e.a.status === "cancelled" || e.a.status === "no_show") && { opacity: 0.5 }, pressed && { backgroundColor: colors.surfaceRaised }]}
          >
            <View style={styles.time}>
              <Text style={{ fontFamily: fonts.display, fontSize: 16, color: colors.text }}>{e.a.startTime}</Text>
              <Text variant="small" style={{ fontSize: 12 }}>
                {e.a.endTime}
              </Text>
            </View>
            <View style={[styles.bar, e.a.status === "confirmed" && { backgroundColor: colors.accent }, e.a.status === "pending" && { backgroundColor: colors.cream }]} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontWeight: "700", fontSize: 15, color: colors.text }} numberOfLines={1}>
                {e.a.customer.name}
              </Text>
              <Text variant="small" numberOfLines={1}>
                {e.a.services.map((s) => s.name).join(" + ")} · {formatBRL(e.a.totalPriceCents).replace(" ", " ")}
              </Text>
              {e.a.status !== "confirmed" ? <Tag tone={e.a.status === "pending" ? "accent" : "neutral"}>{APPOINTMENT_STATUS_LABEL[e.a.status]}</Tag> : null}
            </View>
            <Icon name="chevron" size={18} color={colors.muted} />
          </Pressable>
        ) : (
          <Pressable
            key={`free-${e.start}`}
            testID={`free-${b.displayName}-${e.start}`}
            role={onFree ? "button" : undefined}
            aria-label={`Livre das ${e.start} às ${e.end}`}
            disabled={!onFree}
            onPress={() => onFree?.(e.start)}
            style={({ pressed }) => [styles.free, pressed && { backgroundColor: colors.surface }]}
          >
            <Text variant="small" style={{ flex: 1 }}>
              Livre · {e.start}–{e.end}
            </Text>
            {onFree ? (
              <Text variant="small" style={{ color: colors.accent, fontWeight: "700" }}>
                Agendar
              </Text>
            ) : null}
          </Pressable>
        ),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  todayBtn: { minHeight: 40, paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.lineStrong, justifyContent: "center" },
  dayNav: { flexDirection: "row", alignItems: "center", gap: space.xs },
  week: { flex: 1, flexDirection: "row", gap: 4 },
  dayChip: { flex: 1, alignItems: "center", paddingVertical: 6, borderRadius: radius.md, minHeight: 52, justifyContent: "center", gap: 1 },
  dayChipOn: { backgroundColor: colors.cream },
  filter: { minHeight: 36, paddingHorizontal: space.md + 2, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.lineStrong, justifyContent: "center" },
  filterOn: { backgroundColor: colors.cream, borderColor: colors.cream },
  columns: { flexDirection: "row", flexWrap: "wrap", gap: space.lg },
  column: { flexGrow: 1, flexBasis: 320, gap: space.sm },
  colHead: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: 4 },
  off: { padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, gap: 2 },
  appt: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.md, minHeight: 64 },
  time: { width: 50, alignItems: "flex-start" },
  bar: { width: 4, alignSelf: "stretch", borderRadius: 2, backgroundColor: colors.lineStrong },
  free: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 44, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderStyle: "dashed", borderColor: colors.line },
  fab: { position: "absolute", right: space.lg },
});
