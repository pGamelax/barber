import { APPOINTMENT_STATUS_LABEL, formatBRL, type CustomerDetail } from "@barber/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { dayLabel } from "@/features/agenda";
import { useCustomer, useForgiveNoShows, useUpdateCustomer } from "@/features/customers";
import { phoneFromInput, phoneToDisplay } from "@/lib/format";
import { Banner, Button, colors, fonts, LoadError, radius, space, Tag, Text, TextField } from "@/ui";

/** Ficha do cliente (ADR-050): contato, números, observações internas e histórico. */
export function CustomerDetailBody({ orgId, id, canSchedule }: { orgId: string; id: string; canSchedule: boolean }) {
  const q = useCustomer(orgId, id);
  if (q.isError) return <LoadError error={q.error} fallback="Não foi possível abrir o cliente." onRetry={() => void q.refetch()} />;
  if (!q.data) return <Text>Carregando…</Text>;
  return <Body orgId={orgId} c={q.data} canSchedule={canSchedule} />;
}

function Body({ orgId, c, canSchedule }: { orgId: string; c: CustomerDetail; canSchedule: boolean }) {
  const update = useUpdateCustomer(orgId);
  const [editing, setEditing] = useState(false);
  const [notes, setNotes] = useState(c.internalNotes ?? "");
  const [notesSaved, setNotesSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setNotes(c.internalNotes ?? "");
    setEditing(false);
    setError(null);
    setNotesSaved(false);
  }, [c.id, c.internalNotes]);

  async function saveNotes() {
    setError(null);
    try {
      await update.mutateAsync({ id: c.id, input: { internalNotes: notes } });
      setNotesSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  }

  const digits = c.phone?.replace(/\D/g, "");
  const isFuture = (a: CustomerDetail["appointments"][number]) => (a.status === "pending" || a.status === "confirmed") && Date.parse(a.startsAt) > Date.now();
  // Próximos do mais perto para o mais longe; anteriores do mais recente para o mais antigo.
  const upcoming = c.appointments.filter(isFuture).reverse();
  const past = c.appointments.filter((a) => !isFuture(a));

  return (
    <View style={{ gap: space.lg }}>
      <View style={styles.hero}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: space.sm }}>
          <Text style={styles.heroName} testID="cust-name-title">
            {c.fullName}
          </Text>
          {c.hasAccount ? (
            <View style={styles.pill}>
              <Text style={{ color: colors.cream, fontSize: 12, fontWeight: "700" }}>Usa o app</Text>
            </View>
          ) : null}
        </View>
        {c.phone ? <Text style={styles.heroText}>{phoneToDisplay(c.phone)}</Text> : <Text style={styles.heroText}>Sem telefone</Text>}
        {c.email ? <Text style={styles.heroText}>{c.email}</Text> : null}
        <Text style={styles.heroText}>Cliente desde {new Date(c.createdAt).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</Text>
        <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap", marginTop: 4 }}>
          {digits ? <DarkPill testID="cust-whatsapp" label="WhatsApp" onPress={() => void Linking.openURL(`https://wa.me/${digits}`)} /> : null}
          {c.phone ? <DarkPill label="Ligar" onPress={() => void Linking.openURL(`tel:${c.phone}`)} /> : null}
          {canSchedule ? <DarkPill testID="cust-schedule" label="Agendar" onPress={() => router.push(`/barbearia/${orgId}/agenda/novo?clienteId=${c.id}` as never)} /> : null}
        </View>
      </View>

      <View style={styles.stats}>
        <Stat label="Visitas" value={String(c.stats.visits)} testID="cust-visits" />
        <Stat label="Faltas" value={String(c.stats.noShows)} />
        <Stat label="Cancelados" value={String(c.stats.cancelled)} />
        <Stat label="Total gasto" value={formatBRL(c.stats.spentCents)} />
      </View>
      <NoShowBlock orgId={orgId} c={c} />

      {error ? <Banner tone="error">{error}</Banner> : null}

      {editing ? (
        <EditForm orgId={orgId} c={c} onDone={() => setEditing(false)} />
      ) : (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Observações internas</Text>
          <Text variant="small">Só a equipe vê. Ex.: prefere máquina 2, alergia a algum produto.</Text>
          {c.canEdit ? (
            <>
              <TextField
                testID="cust-notes"
                label="Observações"
                value={notes}
                onChangeText={(v) => {
                  setNotes(v);
                  setNotesSaved(false);
                }}
                multiline
                numberOfLines={3}
                maxLength={1000}
              />
              <View style={{ flexDirection: "row", gap: space.sm, alignItems: "center", flexWrap: "wrap" }}>
                <Button testID="cust-notes-save" variant="secondary" label="Salvar observações" onPress={() => void saveNotes()} loading={update.isPending} disabled={notes === (c.internalNotes ?? "")} />
                {notesSaved ? <Text variant="small" style={{ color: colors.success }}>Salvo.</Text> : null}
                <View style={{ flex: 1 }} />
                <Button testID="cust-edit" variant="ghost" label="Editar dados" onPress={() => setEditing(true)} />
              </View>
            </>
          ) : (
            <Text style={{ color: colors.textSoft }}>{c.internalNotes || "Nenhuma observação."}</Text>
          )}
        </View>
      )}

      <View style={{ gap: space.sm }}>
        <Text style={styles.cardTitle}>Histórico</Text>
        {c.appointments.length === 0 ? <Text variant="small">Nenhum agendamento ainda.</Text> : null}
        {upcoming.length ? <Text variant="label">Próximos</Text> : null}
        {upcoming.map((a) => (
          <ApptRow key={a.id} a={a} future />
        ))}
        {past.length && upcoming.length ? (
          <Text variant="label" style={{ marginTop: space.sm }}>
            Anteriores
          </Text>
        ) : null}
        {past.map((a) => (
          <ApptRow key={a.id} a={a} />
        ))}
      </View>
    </View>
  );
}

function ApptRow({ a, future }: { a: CustomerDetail["appointments"][number]; future?: boolean }) {
  return (
    <View style={[styles.row, (a.status === "cancelled" || a.status === "no_show") && { opacity: 0.65 }]} testID={`cust-appt-${a.date}-${a.time}`}>
      <View style={{ width: 96 }}>
        <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>{dayLabel(a.date)}</Text>
        <Text variant="small">{a.time}</Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: colors.text, fontSize: 14 }} numberOfLines={1}>
          {a.services.join(" + ")}
        </Text>
        <Text variant="small" numberOfLines={1}>
          com {a.barberName} · {formatBRL(a.totalPriceCents)}
        </Text>
      </View>
      <Tag tone={future ? "accent" : "neutral"}>{APPOINTMENT_STATUS_LABEL[a.status]}</Tag>
    </View>
  );
}

/** Faltas (P-35): bloqueio do agendamento online e "liberar". */
function NoShowBlock({ orgId, c }: { orgId: string; c: CustomerDetail }) {
  const forgive = useForgiveNoShows(orgId);
  const b = c.bookingBlock;
  if (!b || (!b.blocked && b.recentNoShows === 0)) return null;
  if (!b.blocked)
    return (
      <Banner tone="info" testID="cust-noshow-warn">
        {`Faltou ${b.recentNoShows} ${b.recentNoShows === 1 ? "vez" : "vezes"} nos últimos 90 dias.${b.threshold ? ` Com ${b.threshold}, o agendamento online é bloqueado.` : ""}`}
      </Banner>
    );
  return (
    <View style={{ gap: space.sm, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface }} testID="cust-blocked">
      <Text style={{ fontWeight: "700", color: colors.danger }}>Agendamento online bloqueado</Text>
      <Text variant="small">
        {`Faltou ${b.recentNoShows} vezes nos últimos 90 dias. Pelo app e pelo link, aparece "fale direto com a barbearia". A equipe continua podendo agendar.`}
      </Text>
      <Button testID="cust-forgive" variant="secondary" label="Liberar agendamento online" onPress={() => forgive.mutate(c.id)} loading={forgive.isPending} />
    </View>
  );
}

function EditForm({ orgId, c, onDone }: { orgId: string; c: CustomerDetail; onDone: () => void }) {
  const update = useUpdateCustomer(orgId);
  const [name, setName] = useState(c.fullName);
  const [phone, setPhone] = useState(phoneToDisplay(c.phone));
  const [email, setEmail] = useState(c.email ?? "");
  const [errors, setErrors] = useState<{ name?: string; phone?: string; email?: string; form?: string }>({});

  async function save() {
    const p = phoneFromInput(phone);
    const next: typeof errors = {};
    if (name.trim().length < 2) next.name = "Informe o nome.";
    if (p === undefined) next.phone = "Use DDD + número, ex.: 11 99999-0000.";
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      await update.mutateAsync({ id: c.id, input: { fullName: name.trim(), phone: p ?? null, email: email.trim() } });
      onDone();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Não foi possível salvar.";
      if (/telefone/i.test(msg)) setErrors({ phone: msg });
      else if (/e-mail/i.test(msg)) setErrors({ email: msg });
      else setErrors({ form: msg });
    }
  }

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Editar dados</Text>
      <TextField testID="cust-name" label="Nome" value={name} onChangeText={setName} error={errors.name} />
      <TextField testID="cust-phone" label="WhatsApp ou telefone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" inputMode="tel" placeholder="11 99999-0000" error={errors.phone} />
      <TextField
        testID="cust-email"
        label="E-mail"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        inputMode="email"
        autoCapitalize="none"
        error={errors.email}
        hint={c.hasAccount ? "Os avisos de agendamento vão para o e-mail da conta do app." : undefined}
      />
      {errors.form ? <Banner tone="error">{errors.form}</Banner> : null}
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <Button testID="cust-save" label="Salvar" onPress={() => void save()} loading={update.isPending} />
        <Button variant="ghost" label="Cancelar" onPress={onDone} />
      </View>
    </View>
  );
}

function Stat({ label, value, testID }: { label: string; value: string; testID?: string }) {
  return (
    <View style={styles.stat}>
      <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.text }} testID={testID}>
        {value}
      </Text>
      <Text variant="small" style={{ fontSize: 12, lineHeight: 16 }}>
        {label}
      </Text>
    </View>
  );
}

function DarkPill({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} role="button" onPress={onPress} style={({ pressed }) => [styles.darkPill, pressed && { opacity: 0.85 }]}>
      <Text style={{ color: colors.cream, fontWeight: "700", fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: colors.cream, borderRadius: radius.xl, padding: space.xl - 4, gap: 4 },
  heroName: { fontFamily: fonts.display, fontSize: 26, lineHeight: 32, color: colors.bg, flex: 1 },
  heroText: { fontSize: 14, lineHeight: 20, color: "#4A463F" },
  pill: { backgroundColor: colors.bg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 3 },
  darkPill: { minHeight: 40, paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: colors.bg, justifyContent: "center" },
  stats: { flexDirection: "row", gap: space.sm, flexWrap: "wrap" },
  stat: { flexGrow: 1, flexBasis: 100, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, gap: 2 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.lg, gap: space.sm },
  cardTitle: { fontFamily: fonts.display, fontSize: 17, color: colors.text },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: colors.surface },
});
