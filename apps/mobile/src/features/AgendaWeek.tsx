import { APPOINTMENT_STATUS_LABEL, formatBRL, occupancy, type AgendaOutput } from "@barber/shared";
import { useQueries } from "@tanstack/react-query";
import { Pressable, StyleSheet, View } from "react-native";
import { api } from "@/lib/api";
import { colors, fonts, radius, space, Text } from "@/ui";
import { dayNumber, weekdayShort } from "./agenda";

/**
 * Visão da semana: os 7 dias lado a lado (computador) ou um embaixo do outro (celular), com os
 * agendamentos, quantos são, o previsto e a ocupação de cada dia. Usa as mesmas consultas da
 * visão do dia (cache compartilhado), então abrir um dia é instantâneo.
 */
export function AgendaWeek({
  orgId,
  days,
  today,
  only,
  wide,
  onOpenDay,
  onOpenAppointment,
}: {
  orgId: string;
  days: string[];
  today: string;
  only: string | null;
  wide: boolean;
  onOpenDay: (date: string) => void;
  onOpenAppointment: (date: string, id: string) => void;
}) {
  const results = useQueries({
    queries: days.map((d) => ({
      queryKey: ["agenda", orgId, d],
      queryFn: () => api<AgendaOutput>(`/v1/orgs/${orgId}/agenda?date=${d}`),
      refetchInterval: 60_000,
    })),
  });
  const many = !only && (results.find((r) => r.data)?.data?.barbers.length ?? 0) > 1;

  return (
    <View style={[styles.week, wide && styles.weekWide]} testID="agenda-week">
      {days.map((d, i) => {
        const data = results[i]?.data;
        const barbers = (data?.barbers ?? []).filter((b) => !only || b.id === only);
        const appts = barbers
          .flatMap((b) => b.appointments.map((a) => ({ a, barber: b.displayName })))
          .sort((x, y) => x.a.startTime.localeCompare(y.a.startTime));
        const live = appts.filter((x) => x.a.status !== "cancelled" && x.a.status !== "no_show");
        const occ = occupancy(barbers);
        const closed = data && occ.workMinutes === 0 && live.length === 0;
        return (
          <View key={d} style={[styles.day, wide && styles.dayWide, d === today && styles.dayToday]} testID={`week-day-${d}`}>
            <Pressable role="button" aria-label={`Abrir o dia ${dayNumber(d)}`} onPress={() => onOpenDay(d)} style={styles.head} testID={`week-open-${d}`}>
              <Text style={{ fontSize: 12, fontWeight: "700", color: d === today ? colors.accent : colors.muted, textTransform: "capitalize" }}>{weekdayShort(d)}</Text>
              <Text style={{ fontFamily: fonts.display, fontSize: 20, color: d === today ? colors.accent : colors.text }}>{dayNumber(d)}</Text>
              {!wide ? <View style={{ flex: 1 }} /> : null}
              {data && !closed ? (
                <Text variant="small" style={{ fontSize: 12 }} testID={`week-count-${d}`}>
                  {live.length ? `${live.length} · ${formatBRL(live.reduce((n, x) => n + x.a.totalPriceCents, 0))}` : "livre"}
                </Text>
              ) : null}
            </Pressable>
            {data && !closed ? (
              <View style={styles.bar} aria-label={`Ocupação ${Math.round(occ.rate * 100)}%`} testID={`week-occ-${d}`}>
                <View style={[styles.fill, { width: `${Math.round(occ.rate * 100)}%` }]} />
              </View>
            ) : null}
            {!data ? <Text variant="small">…</Text> : null}
            {closed ? <Text variant="small">Fechado</Text> : null}
            {appts.map(({ a, barber }) => (
              <Pressable
                key={a.id}
                testID={`week-appt-${a.customer.name}-${d}-${a.startTime}`}
                role="button"
                aria-label={`${a.startTime} ${a.customer.name}`}
                onPress={() => onOpenAppointment(d, a.id)}
                style={({ pressed }) => [
                  styles.appt,
                  a.status === "pending" && { borderLeftColor: colors.cream },
                  (a.status === "cancelled" || a.status === "no_show") && { opacity: 0.45 },
                  pressed && { backgroundColor: colors.surfaceRaised },
                ]}
              >
                <Text style={{ fontWeight: "700", fontSize: 12, color: colors.textSoft }}>
                  {a.startTime}–{a.endTime}
                </Text>
                <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: "600", color: colors.text }}>
                  {a.customer.name}
                </Text>
                  {many || a.status !== "confirmed" ? (
                    <Text numberOfLines={1} variant="small" style={{ fontSize: 11, lineHeight: 14 }}>
                      {[many ? barber : null, a.status !== "confirmed" ? APPOINTMENT_STATUS_LABEL[a.status] : null].filter(Boolean).join(" · ")}
                    </Text>
                  ) : null}
              </Pressable>
            ))}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  week: { gap: space.sm },
  weekWide: { flexDirection: "row", alignItems: "stretch" },
  day: { gap: 6, padding: space.sm, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: "transparent" },
  dayWide: { flex: 1, minWidth: 0, minHeight: 320 },
  dayToday: { borderColor: colors.accent },
  head: { flexDirection: "row", alignItems: "baseline", gap: 6, flexWrap: "wrap", minHeight: 32 },
  bar: { height: 4, borderRadius: 2, backgroundColor: colors.line, overflow: "hidden" },
  fill: { height: 4, backgroundColor: colors.accent },
  appt: { gap: 1, paddingVertical: 6, paddingHorizontal: 8, borderRadius: radius.sm, backgroundColor: colors.bg, borderLeftWidth: 3, borderLeftColor: colors.accent },
});
