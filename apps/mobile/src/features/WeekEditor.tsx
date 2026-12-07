import { applyBreak, findOverlap, timeOfDay, toMinutes, WEEKDAYS, type WeekRange } from "@barber/shared";
import { useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { Button, colors, Icon, radius, space, Text, TextField, useIsWide } from "@/ui";
import { maskTime, WEEK_ORDER } from "./schedule";

/** Faixa em edição: texto livre até salvar. */
export type DraftRange = { weekday: number; start: string; end: string };

const DEFAULT_RANGE = { start: "09:00", end: "19:00" };

/** Valida as faixas digitadas; devolve erro por dia (ou nenhum). */
export function validateWeek(ranges: DraftRange[]): Record<number, string> {
  const errors: Record<number, string> = {};
  for (const r of ranges) {
    if (!timeOfDay.safeParse(r.start).success || !timeOfDay.safeParse(r.end).success) errors[r.weekday] ??= "Use horas como 09:00, de 5 em 5 minutos.";
    else if (toMinutes(r.start) >= toMinutes(r.end)) errors[r.weekday] ??= "O fim precisa ser depois do início.";
  }
  if (!Object.keys(errors).length) {
    const o = findOverlap(ranges as WeekRange[]);
    if (o) errors[o.weekday] = "Há faixas que se sobrepõem neste dia.";
  }
  return errors;
}

/**
 * Editor da semana: cada dia aberto ou fechado, com uma ou mais faixas (ex.: manhã e tarde).
 * `hint(weekday)` mostra uma referência (ex.: o funcionamento da barbearia) embaixo do dia.
 */
export function WeekEditor({
  value,
  onChange,
  disabled,
  errors = {},
  hint,
  testID = "day",
}: {
  value: DraftRange[];
  onChange: (v: DraftRange[]) => void;
  disabled?: boolean;
  errors?: Record<number, string>;
  hint?: (weekday: number) => string | null;
  testID?: string;
}) {
  const wide = useIsWide();
  const ofDay = (d: number) => value.filter((r) => r.weekday === d);
  const replaceDay = (d: number, rs: DraftRange[]) => onChange([...value.filter((r) => r.weekday !== d), ...rs].sort((a, b) => a.weekday - b.weekday));

  return (
    <View style={{ gap: space.sm }}>
      {disabled || !value.length ? null : <BreakTool testID={testID} onApply={(s, e) => onChange(applyBreak(value, s, e))} />}
      <View style={[styles.week, wide && styles.weekWide]}>
        {WEEK_ORDER.map((d) => {
          const rs = ofDay(d);
          const open = rs.length > 0;
          const ref = hint?.(d);
          return (
            <View key={d} style={[styles.day, wide && styles.dayWide]} testID={`${testID}-${d}`}>
              <View style={styles.dayHead}>
                <Text style={{ fontWeight: "700", fontSize: 15, color: colors.text, flex: 1 }}>{WEEKDAYS[d]}</Text>
                {!disabled && open ? (
                  <Pressable
                    testID={`${testID}-${d}-copy`}
                    role="button"
                    aria-label={`Copiar ${WEEKDAYS[d]} para os outros dias abertos`}
                    onPress={() => {
                      const otherOpen = WEEK_ORDER.filter((x) => x !== d && ofDay(x).length > 0);
                      onChange([...rs, ...otherOpen.flatMap((x) => rs.map((r) => ({ ...r, weekday: x })))].sort((a, b) => a.weekday - b.weekday));
                    }}
                    style={styles.copy}
                  >
                    <Text variant="small" style={{ color: colors.accent, fontWeight: "600" }}>
                      Copiar p/ abertos
                    </Text>
                  </Pressable>
                ) : null}
                {open ? null : <Text variant="small">Fechado</Text>}
                <Switch
                  testID={`${testID}-${d}-toggle`}
                  accessibilityLabel={`${WEEKDAYS[d]} aberto`}
                  value={open}
                  disabled={disabled}
                  onValueChange={(on) => replaceDay(d, on ? [{ weekday: d, ...DEFAULT_RANGE }] : [])}
                  trackColor={{ false: colors.lineStrong, true: colors.accent }}
                  thumbColor={colors.cream}
                  {...({ activeThumbColor: colors.cream } as object)}
                />
              </View>
              {rs.map((r, i) => (
                <View key={i} style={styles.range}>
                  <View style={{ flex: 1 }}>
                    <TextField
                      testID={`${testID}-${d}-start-${i}`}
                      label={i === 0 ? "Abre" : "Volta"}
                      value={r.start}
                      editable={!disabled}
                      inputMode="numeric"
                      keyboardType="number-pad"
                      maxLength={5}
                      onChangeText={(t) => replaceDay(d, rs.map((x, j) => (j === i ? { ...x, start: maskTime(t) } : x)))}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <TextField
                      testID={`${testID}-${d}-end-${i}`}
                      label={i === rs.length - 1 ? "Fecha" : "Pausa"}
                      value={r.end}
                      editable={!disabled}
                      inputMode="numeric"
                      keyboardType="number-pad"
                      maxLength={5}
                      onChangeText={(t) => replaceDay(d, rs.map((x, j) => (j === i ? { ...x, end: maskTime(t) } : x)))}
                    />
                  </View>
                  {!disabled && rs.length > 1 ? (
                    <Pressable
                      testID={`${testID}-${d}-remove-${i}`}
                      role="button"
                      aria-label="Remover faixa"
                      onPress={() => replaceDay(d, rs.filter((_, j) => j !== i))}
                      style={styles.remove}
                    >
                      <View style={{ transform: [{ rotate: "45deg" }] }}>
                        <Icon name="plus" size={18} color={colors.textSoft} />
                      </View>
                    </Pressable>
                  ) : null}
                </View>
              ))}
              {!disabled && open && rs.length < 4 ? (
                <Pressable
                  testID={`${testID}-${d}-add`}
                  role="button"
                  onPress={() => {
                    const last = rs[rs.length - 1]!;
                    const startMin = Math.min(toMinutes(last.end) + 60, 23 * 60);
                    const hh = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
                    replaceDay(d, [...rs, { weekday: d, start: hh(startMin), end: hh(Math.min(startMin + 120, 24 * 60)) }]);
                  }}
                  style={styles.add}
                >
                  <Icon name="plus" size={16} color={colors.accent} />
                  <Text variant="small" style={{ color: colors.accent, fontWeight: "600" }}>
                    Adicionar faixa (ex.: depois do almoço)
                  </Text>
                </Pressable>
              ) : null}
              {ref ? <Text variant="small">{ref}</Text> : null}
              {errors[d] ? (
                <Text variant="small" style={{ color: colors.danger }} testID={`${testID}-${d}-error`}>
                  {errors[d]}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** Intervalo fixo (ex.: almoço) aplicado de uma vez a todos os dias abertos. */
function BreakTool({ onApply, testID }: { onApply: (start: string, end: string) => void; testID: string }) {
  const [start, setStart] = useState("12:00");
  const [end, setEnd] = useState("13:00");
  const [done, setDone] = useState(false);
  const valid = timeOfDay.safeParse(start).success && timeOfDay.safeParse(end).success && toMinutes(start) < toMinutes(end);
  return (
    <View style={[styles.day, styles.breakTool]} testID={`${testID}-break`}>
      <View style={{ flexBasis: "100%", gap: 2 }}>
        <Text style={{ fontWeight: "700", fontSize: 15, color: colors.text }}>Intervalo de almoço</Text>
        <Text variant="small">Tira esse horário de todos os dias abertos de uma vez. Depois é só salvar.</Text>
      </View>
      <View style={{ width: 110 }}>
        <TextField testID={`${testID}-break-start`} label="De" value={start} inputMode="numeric" keyboardType="number-pad" maxLength={5} onChangeText={(t) => (setStart(maskTime(t)), setDone(false))} />
      </View>
      <View style={{ width: 110 }}>
        <TextField testID={`${testID}-break-end`} label="Até" value={end} inputMode="numeric" keyboardType="number-pad" maxLength={5} onChangeText={(t) => (setEnd(maskTime(t)), setDone(false))} />
      </View>
      <Button
        testID={`${testID}-break-apply`}
        variant="secondary"
        label={done ? "Aplicado ✓" : "Aplicar a todos os dias"}
        disabled={!valid}
        onPress={() => {
          onApply(start, end);
          setDone(true);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  week: { gap: space.sm },
  weekWide: { flexDirection: "row", flexWrap: "wrap" },
  dayWide: { flexBasis: 380, flexGrow: 1, maxWidth: "49.4%" },
  day: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.lg, gap: space.sm },
  dayHead: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 32 },
  copy: { minHeight: 32, justifyContent: "center", paddingHorizontal: space.xs },
  range: { flexDirection: "row", alignItems: "flex-end", gap: space.sm },
  remove: { width: 44, height: 48, alignItems: "center", justifyContent: "center" },
  add: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36 },
  breakTool: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end" },
});
