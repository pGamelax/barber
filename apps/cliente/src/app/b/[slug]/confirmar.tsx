import { formatBRL } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { dayLabel, newIdempotencyKey, saveReturnTo, useBook, usePublicOrg } from "@/features/booking";
import { ApiError } from "@/lib/api";
import { StepHeader } from "@/features/StepHeader";
import { authClient } from "@/lib/auth-client";
import { phoneFromInput } from "@/lib/format";
import { Banner, Button, colors, fonts, radius, Screen, ScreenHeader, space, Text, TextField } from "@/ui";

/** Confirmação: resumo, WhatsApp opcional e observação. Exige conta (e-mail confirmado). */
export default function Confirm() {
  const { slug, s, b, t } = useLocalSearchParams<{ slug: string; s: string; b?: string; t: string }>();
  const org = usePublicOrg(slug);
  const book = useBook(slug);
  const { data: session, isPending } = authClient.useSession();
  // Uma chave por tentativa: tocar duas vezes ou repetir após falha de rede não duplica.
  const [key] = useState(newIdempotencyKey);
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const here = `/b/${slug}/confirmar?s=${s}&b=${b ?? ""}&t=${encodeURIComponent(t)}`;

  useEffect(() => {
    if (!isPending && !session) void saveReturnTo(here).then(() => router.replace("/entrar"));
  }, [isPending, session, here]);

  const o = org.data;
  const serviceIds = (s ?? "").split(",").filter(Boolean);
  const chosen = (o?.services ?? []).filter((x) => serviceIds.includes(x.id));
  const barber = o?.barbers.find((x) => x.id === b);
  const when = o ? new Date(t) : null;
  const date = when ? when.toLocaleDateString("en-CA", { timeZone: o!.timezone }) : "";
  const time = when ? when.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: o!.timezone }) : "";

  async function submit() {
    setError(null);
    const p = phone.trim() ? phoneFromInput(phone) : null;
    if (p === undefined) return setError("WhatsApp inválido. Use DDD + número, ex.: 11 98888-7777.");
    try {
      const r = await book.mutateAsync({ key, input: { serviceIds, barberId: b || null, startsAt: t, phone: p, notes } });
      router.replace(`/b/${slug}/pronto?id=${r.id}&status=${r.status}&barbeiro=${encodeURIComponent(r.barberName)}&t=${encodeURIComponent(r.startsAt)}` as never);
    } catch (e) {
      if (e instanceof ApiError && e.code === "SLOT_UNAVAILABLE") return setError("Esse horário acabou de ser ocupado. Volte e escolha outro.");
      if (e instanceof ApiError && e.code === "BOOKING_BLOCKED") return setError(`Não foi possível agendar pelo app. Para marcar, fale direto com a ${o?.name ?? "barbearia"}.`);
      if (e instanceof ApiError && e.code === "EMAIL_NOT_VERIFIED") return setError("Confirme seu e-mail pelo link que enviamos e tente de novo.");
      setError(e instanceof Error ? e.message : "Não foi possível agendar.");
    }
  }

  return (
    <Screen>
      <ScreenHeader title={o?.name ?? "Agendar"} onBack={() => (router.canGoBack() ? router.back() : router.replace(`/b/${slug}` as never))} backLabel="Voltar para Dia e horário" />
      <StepHeader step={4} total={4} title="Confirmar" />
      {o && when ? (
        <View style={{ gap: space.lg }}>
          <View style={styles.hero}>
            <Text style={styles.eyebrow}>{o.name}</Text>
            <Text style={styles.time} testID="confirm-when">
              {dayLabel(date)}, {time}
            </Text>
            <Text style={styles.text}>
              {chosen.map((x) => x.name).join(" + ")} · {barber ? `com ${barber.displayName}` : "com qualquer profissional"}
            </Text>
            <Text style={styles.total}>{formatBRL(chosen.reduce((n, x) => n + x.priceCents, 0))}</Text>
            <Text style={styles.text}>Pagamento na barbearia.</Text>
          </View>
          {session ? <Text variant="small">Agendando como {session.user.name} ({session.user.email}).</Text> : null}
          <TextField testID="phone" label="WhatsApp (opcional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" inputMode="tel" placeholder="11 98888-7777" hint="A barbearia usa para avisar de imprevistos." />
          <TextField testID="notes" label="Observação (opcional)" value={notes} onChangeText={setNotes} maxLength={500} />
          {error ? <Banner tone="error" testID="book-error">{error}</Banner> : null}
          <Button testID="book" label="Confirmar agendamento" onPress={submit} loading={book.isPending} disabled={!session} />
          {o.rules.cancellationWindowMinutes > 0 ? (
            <Text variant="small">Você pode cancelar pelo app até {Math.round(o.rules.cancellationWindowMinutes / 60) || 1} h antes.</Text>
          ) : null}
        </View>
      ) : (
        <Text>Carregando…</Text>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: colors.cream, borderRadius: radius.xl, padding: space.xl - 4, gap: 6 },
  eyebrow: { fontSize: 12, fontWeight: "700", letterSpacing: 1, textTransform: "uppercase", color: "#4A463F" },
  time: { fontFamily: fonts.display, fontSize: 24, lineHeight: 30, color: colors.bg },
  text: { fontSize: 14, lineHeight: 20, color: "#4A463F" },
  total: { fontFamily: fonts.display, fontSize: 22, color: colors.bg, marginTop: 4 },
});
