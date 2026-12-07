import { APPOINTMENT_STATUS_LABEL, formatBRL, type AgendaAppointment, type AgendaBarber } from "@barber/shared";
import { useRef, useState } from "react";
import { PanResponder, Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { photoUrl } from "@/lib/config";
import { Avatar, colors, fonts, space, Text } from "@/ui";

/**
 * Agenda do dia em grade (computador): um profissional por coluna, horas nas linhas, blocos
 * do tamanho do atendimento, fora do expediente escurecido e linha de "agora". Trechos livres
 * são clicáveis para agendar ali. Agendamentos que podem ser remarcados se arrastam para outro
 * horário ou profissional (ADR-055); a confirmação fica com quem usa a grade (`onMove`).
 */
const HOUR = 64;
const SNAP = 15;
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

const LOOK: Record<AgendaAppointment["status"], { bg: string; border: string; meta: string; name: string; dashed?: boolean; strike?: boolean }> = {
  confirmed: { bg: colors.accentSoft, border: colors.accentSoft, meta: "#8FD9B1", name: colors.text },
  pending: { bg: colors.surfaceRaised, border: colors.lineStrong, meta: colors.textSoft, name: colors.text, dashed: true },
  completed: { bg: colors.surface, border: colors.line, meta: colors.muted, name: colors.textSoft },
  no_show: { bg: colors.surface, border: colors.line, meta: colors.muted, name: colors.muted, strike: true },
  cancelled: { bg: colors.surface, border: colors.line, meta: colors.muted, name: colors.muted, strike: true },
};

export function AgendaGrid({
  barbers,
  nowMin,
  selectedId,
  onOpen,
  onFree,
  onMove,
}: {
  barbers: AgendaBarber[];
  /** Minutos desde 0h no fuso da barbearia, só quando o dia mostrado é hoje. */
  nowMin: number | null;
  selectedId: string | null;
  onOpen: (a: AgendaAppointment) => void;
  onFree?: (barberId: string, start: string) => void;
  /** Soltou um agendamento arrastado: profissional de destino e minutos de deslocamento. */
  onMove?: (a: AgendaAppointment, barberId: string, deltaMinutes: number) => void;
}) {
  const [colWidth, setColWidth] = useState(200);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const onColLayout = (e: LayoutChangeEvent) => setColWidth(e.nativeEvent.layout.width || 200);
  const moveOf = (barberIndex: number, d: { dx: number; dy: number }) => {
    const target = Math.min(barbers.length - 1, Math.max(0, barberIndex + Math.round(d.dx / colWidth)));
    const minutes = Math.round(((d.dy / HOUR) * 60) / SNAP) * SNAP;
    return { target, minutes };
  };
  // Janela: 8h às 19h, alargada para caber expediente e atendimentos fora dela.
  const all = barbers.flatMap((b) => [...b.working, ...b.appointments.map((a) => ({ start: a.startTime, end: a.endTime }))]);
  const first = Math.min(8, ...all.map((r) => Math.floor(toMin(r.start) / 60)));
  const last = Math.max(19, ...all.map((r) => Math.ceil(toMin(r.end) / 60)));
  const top = (m: number) => ((m - first * 60) / 60) * HOUR;
  const height = (last - first) * HOUR;
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const showNow = nowMin !== null && nowMin >= first * 60 && nowMin <= last * 60;

  return (
    <ScrollView horizontal contentContainerStyle={{ minWidth: "100%" }} showsHorizontalScrollIndicator>
      <View style={{ flex: 1, minWidth: 64 + barbers.length * 200 }}>
        <View style={styles.headRow}>
          <View style={{ width: 64 }} />
          {barbers.map((b) => {
            const live = b.appointments.filter((a) => a.status !== "cancelled" && a.status !== "no_show");
            const sum = live.reduce((n, a) => n + a.totalPriceCents, 0);
            return (
              <View key={b.id} style={styles.head} testID={`agenda-${b.displayName}`}>
                <Avatar name={b.displayName} size={32} uri={photoUrl(b.photoId)} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontWeight: "700", fontSize: 14, color: colors.text }} numberOfLines={1}>
                    {b.displayName}
                    {b.isMe ? " · você" : ""}
                  </Text>
                  <Text variant="small" style={{ fontSize: 12, lineHeight: 16 }} numberOfLines={1}>
                    {b.offReason ?? (live.length ? `${live.length} ${live.length === 1 ? "horário" : "horários"} · ${formatBRL(sum)}` : b.working.length ? "Livre o dia todo" : "Não atende")}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>

        <View style={{ flexDirection: "row" }}>
          <View style={{ width: 64, height }}>
            {hours.map((h) => (
              <Text key={h} variant="small" style={[styles.hourLabel, { top: (h - first) * HOUR - 8 }]}>
                {String(h).padStart(2, "0")}:00
              </Text>
            ))}
            {showNow ? (
              <View style={[styles.nowTag, { top: top(nowMin!) - 9 }]}>
                <Text style={{ fontSize: 11, fontWeight: "700", color: colors.onAccent }}>
                  {String(Math.floor(nowMin! / 60)).padStart(2, "0")}:{String(nowMin! % 60).padStart(2, "0")}
                </Text>
              </View>
            ) : null}
          </View>

          {barbers.map((b, bi) => {
            // Fora do expediente: tudo que não está em `working`.
            const closed: { s: number; e: number }[] = [];
            let cursor = first * 60;
            for (const w of [...b.working].sort((x, y) => toMin(x.start) - toMin(y.start))) {
              if (toMin(w.start) > cursor) closed.push({ s: cursor, e: toMin(w.start) });
              cursor = Math.max(cursor, toMin(w.end));
            }
            if (cursor < last * 60) closed.push({ s: cursor, e: last * 60 });
            return (
              <View key={b.id} style={[styles.col, { height }, drag && b.appointments.some((x) => x.id === drag.id) && { zIndex: 5 }]} onLayout={bi === 0 ? onColLayout : undefined}>
                {hours.map((h) => (
                  <View key={h} style={[styles.hourLine, { top: (h - first) * HOUR }]} />
                ))}
                {hours.slice(0, -1).map((h) => (
                  <View key={`h${h}`} style={[styles.halfLine, { top: (h - first) * HOUR + HOUR / 2 }]} />
                ))}
                {closed.map((c) => (
                  <View key={c.s} style={[styles.closed, { top: top(c.s), height: top(c.e) - top(c.s) }]} />
                ))}
                {b.offReason ? (
                  <View style={[styles.closed, styles.offNote, { top: 0, height }]}>
                    <Text variant="small">{b.offReason}</Text>
                  </View>
                ) : null}

                {b.free.flatMap((f) => {
                  // Trechos livres em células de 30 min: clicar agenda naquele horário.
                  const cells: { at: number; until: number }[] = [];
                  for (let m = toMin(f.start); m < toMin(f.end); m += 30) cells.push({ at: m, until: Math.min(m + 30, toMin(f.end)) });
                  return cells.map((c) => {
                    const label = `${String(Math.floor(c.at / 60)).padStart(2, "0")}:${String(c.at % 60).padStart(2, "0")}`;
                    return (
                      <Pressable
                        key={`free-${label}`}
                        testID={`free-${b.displayName}-${label}`}
                        role={onFree ? "button" : undefined}
                        aria-label={`Livre às ${label}${onFree ? ": agendar" : ""}`}
                        disabled={!onFree}
                        onPress={() => onFree?.(b.id, label)}
                        style={(st) => [styles.free, { top: top(c.at) + 1, height: Math.max(top(c.until) - top(c.at) - 2, 10) }, (st as { hovered?: boolean }).hovered && onFree && styles.freeHover]}
                      >
                        {(st) =>
                          (st as { hovered?: boolean }).hovered && onFree ? (
                            <Text style={{ fontSize: 12, fontWeight: "700", color: colors.accent }}>+ Agendar às {label}</Text>
                          ) : null
                        }
                      </Pressable>
                    );
                  });
                })}

                {b.appointments.map((a) => {
                  const look = LOOK[a.status];
                  const s = toMin(a.startTime);
                  const h = Math.max(top(toMin(a.endTime)) - top(s) - 3, 26);
                  const on = a.id === selectedId;
                  const roomy = h >= 54;
                  const dragging = drag?.id === a.id ? drag : null;
                  const preview = dragging ? moveOf(bi, dragging) : null;
                  const block = (
                    <Pressable
                      key={a.id}
                      testID={`appt-${a.customer.name}-${a.startTime}`}
                      role="button"
                      aria-label={`${a.startTime} ${a.customer.name}, ${APPOINTMENT_STATUS_LABEL[a.status]}`}
                      onPress={() => onOpen(a)}
                      style={(st) => [
                        styles.appt,
                        { top: top(s) + 1.5, height: h, backgroundColor: look.bg, borderColor: look.border, borderStyle: look.dashed ? "dashed" : "solid" },
                        on && { borderColor: colors.accent, borderWidth: 2, borderStyle: "solid" },
                        (st as { hovered?: boolean }).hovered && !on && { borderColor: colors.textSoft },
                      ]}
                    >
                      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 6 }}>
                        <Text style={[styles.meta, { color: look.meta }]} numberOfLines={1}>
                          {a.startTime}–{a.endTime}
                          {roomy ? "" : `  ${a.customer.name}`}
                        </Text>
                        <Text style={[styles.meta, { color: look.meta }]} numberOfLines={1}>
                          {a.status === "confirmed" ? "" : APPOINTMENT_STATUS_LABEL[a.status]}
                        </Text>
                      </View>
                      {roomy ? (
                        <>
                          <Text style={{ fontWeight: "700", fontSize: 13, color: look.name, textDecorationLine: look.strike ? "line-through" : "none" }} numberOfLines={1}>
                            {a.customer.name}
                          </Text>
                          <Text style={[styles.meta, { color: look.meta }]} numberOfLines={1}>
                            {a.services.map((x) => x.name).join(" + ")}
                          </Text>
                        </>
                      ) : null}
                    </Pressable>
                  );
                  if (!onMove || !a.canReschedule) return block;
                  return (
                    <Draggable
                      key={a.id}
                      onDrag={(dx, dy) => setDrag({ id: a.id, dx, dy })}
                      onDrop={(dx, dy) => {
                        setDrag(null);
                        const m = moveOf(bi, { dx, dy });
                        if (m.minutes !== 0 || m.target !== bi) onMove(a, barbers[m.target]!.id, m.minutes);
                      }}
                      style={[
                        StyleSheet.absoluteFill,
                        dragging && { zIndex: 10, transform: [{ translateX: preview!.target * colWidth - bi * colWidth }, { translateY: (preview!.minutes / 60) * HOUR }] },
                      ]}
                    >
                      {block}
                      {dragging ? (
                        <View pointerEvents="none" style={[styles.dragTag, { top: top(s) - 22 }]}>
                          <Text style={{ fontSize: 12, fontWeight: "700", color: colors.onAccent }}>
                            {clock(s + preview!.minutes)}
                            {preview!.target !== bi ? ` · ${barbers[preview!.target]!.displayName}` : ""}
                          </Text>
                        </View>
                      ) : null}
                    </Draggable>
                  );
                })}

                {showNow ? <View pointerEvents="none" style={[styles.nowLine, { top: top(nowMin!) }]} /> : null}
              </View>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(((m % 60) + 60) % 60).padStart(2, "0")}`;

/** Camada que arrasta o bloco: só assume o toque depois de mover alguns pixels (o clique continua abrindo). */
function Draggable({ children, onDrag, onDrop, style }: { children: React.ReactNode; onDrag: (dx: number, dy: number) => void; onDrop: (dx: number, dy: number) => void; style: object }) {
  const cb = useRef({ onDrag, onDrop });
  cb.current = { onDrag, onDrop };
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6,
      onPanResponderMove: (_, g) => cb.current.onDrag(g.dx, g.dy),
      onPanResponderRelease: (_, g) => cb.current.onDrop(g.dx, g.dy),
      onPanResponderTerminate: () => cb.current.onDrop(0, 0),
    }),
  ).current;
  return (
    <View style={style} pointerEvents="box-none">
      <View {...pan.panHandlers} style={StyleSheet.absoluteFill} pointerEvents="box-none">
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dragTag: { position: "absolute", left: 8, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: colors.accent },
  headRow: { flexDirection: "row", borderBottomWidth: 1, borderColor: colors.line },
  head: { flex: 1, minWidth: 200, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.md, height: 60, borderLeftWidth: 1, borderColor: colors.line },
  hourLabel: { position: "absolute", right: 10, fontSize: 12, lineHeight: 16, color: colors.muted },
  nowTag: { position: "absolute", right: 6, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 6, backgroundColor: colors.accent },
  col: { flex: 1, minWidth: 200, position: "relative", borderLeftWidth: 1, borderColor: colors.line },
  hourLine: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: "#2A2B2E" },
  halfLine: { position: "absolute", left: 0, right: 0, height: 1, backgroundColor: "#1E2024" },
  closed: { position: "absolute", left: 0, right: 0, backgroundColor: "rgba(0,0,0,0.28)" },
  offNote: { alignItems: "center", paddingTop: space.lg },
  free: { position: "absolute", left: 4, right: 4, borderRadius: 8, paddingHorizontal: 8, justifyContent: "center" },
  freeHover: { backgroundColor: "rgba(59,227,139,0.08)", borderWidth: 1, borderStyle: "dashed", borderColor: colors.accent },
  appt: { position: "absolute", left: 5, right: 5, borderRadius: 10, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 5, gap: 1, overflow: "hidden" },
  meta: { fontSize: 12, lineHeight: 16, fontFamily: fonts.body },
  nowLine: { position: "absolute", left: 0, right: 0, height: 2, backgroundColor: colors.accent },
});
