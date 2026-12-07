import type { SlotsOutput } from "@barber/shared";
import { Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { Banner, colors, fonts, radius, space, Text } from "@/ui";
import { dayNumber, weekdayShort } from "./agenda";

/**
 * Dia + horário para a equipe (agendar e remarcar). "Encaixe" mostra também os horários fora do
 * expediente, do almoço e de bloqueios — nunca sobre outro cliente (ADR-055).
 */
export function SlotPicker({
  days,
  today,
  date,
  onDate,
  slots,
  value,
  onChange,
  fit,
  onFit,
  testID,
}: {
  days: string[];
  today: string;
  date: string;
  onDate: (d: string) => void;
  slots: { data?: SlotsOutput; isPending: boolean; error: Error | null };
  value: string | null;
  onChange: (startsAt: string) => void;
  fit: boolean;
  onFit: (on: boolean) => void;
  testID: string;
}) {
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {days.map((d) => {
          const on = d === date;
          return (
            <Pressable key={d} testID={`${testID}-day-${d}`} role="radio" aria-checked={on} onPress={() => onDate(d)} style={[styles.day, on && styles.dayOn]}>
              <Text style={{ fontSize: 11, fontWeight: "600", color: on ? colors.bg : colors.muted, textTransform: "capitalize" }}>{d === today ? "hoje" : weekdayShort(d)}</Text>
              <Text style={{ fontFamily: fonts.display, fontSize: 17, color: on ? colors.bg : colors.text }}>{dayNumber(d)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={styles.fit}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: "600", color: colors.text }}>Encaixe</Text>
          <Text variant="small">Mostra também horários fora do expediente, no almoço ou em bloqueios.</Text>
        </View>
        <Switch
          testID={`${testID}-fit`}
          accessibilityLabel="Encaixe"
          value={fit}
          onValueChange={onFit}
          trackColor={{ false: colors.lineStrong, true: colors.accent }}
          thumbColor={colors.cream}
          {...({ activeThumbColor: colors.cream } as object)}
        />
      </View>
      {slots.isPending ? <Text variant="small">Buscando horários…</Text> : null}
      {slots.error ? <Banner tone="error">{slots.error.message}</Banner> : null}
      {slots.data && slots.data.slots.length === 0 ? <Text variant="small">Sem horário livre neste dia{fit ? "" : ". Ligue o encaixe para ver horários fora do expediente"}.</Text> : null}
      <View style={styles.slots}>
        {slots.data?.slots.map((s) => {
          const on = s.startsAt === value;
          return (
            <Pressable key={s.startsAt} testID={`${testID}-slot-${s.time}`} role="radio" aria-checked={on} onPress={() => onChange(s.startsAt)} style={[styles.slot, on && styles.slotOn]}>
              <Text style={{ fontWeight: "700", fontSize: 14, color: on ? colors.onAccent : colors.text }}>{s.time}</Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  day: { width: 52, minHeight: 56, alignItems: "center", justifyContent: "center", borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, gap: 1 },
  dayOn: { backgroundColor: colors.cream, borderColor: colors.cream },
  fit: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 4 },
  slots: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  slot: { minWidth: 72, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, borderWidth: 1, borderColor: colors.lineStrong },
  slotOn: { backgroundColor: colors.accent, borderColor: colors.accent },
});
