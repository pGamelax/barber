import { APPOINTMENT_STATUS_LABEL, formatBRL, type MyAppointment } from "@barber/shared";
import { Link, router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { dayLabel, takeReturnTo, useCancelMine, useMyAppointments } from "@/features/booking";
import { authClient } from "@/lib/auth-client";
import { Banner, Brand, Button, colors, fonts, radius, Screen, space, Tag, Text } from "@/ui";

/** Início do app do cliente: "Meus horários" (com conta) ou como chegar à barbearia. */
export default function Home() {
  const { data: session, isPending } = authClient.useSession();
  const mine = useMyAppointments(!!session);
  const cancel = useCancelMine();
  const [confirming, setConfirming] = useState<string | null>(null);

  // Voltou de "entrar" com um agendamento em andamento? Retoma.
  useEffect(() => {
    if (session) void takeReturnTo().then((p) => p && router.replace(p as never));
  }, [session]);

  if (isPending) return <Screen><Text>Carregando…</Text></Screen>;
  if (!session) {
    return (
      <Screen>
        <Brand />
        <Text variant="display">Agende na sua barbearia</Text>
        <Text>Abra o link que a sua barbearia divulga (ex.: no Instagram ou no WhatsApp) para ver os horários livres e agendar.</Text>
        <Link href="/entrar" asChild>
          <Button testID="go-signin" variant="secondary" label="Entrar para ver meus horários" />
        </Link>
      </Screen>
    );
  }

  const now = Date.now();
  const items = mine.data ?? [];
  const upcoming = items.filter((a) => Date.parse(a.endsAt) > now && (a.status === "confirmed" || a.status === "pending")).reverse();
  const past = items.filter((a) => !upcoming.includes(a));

  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Brand />
        <Button variant="ghost" label="Sair" onPress={() => void authClient.signOut()} testID="signout" />
      </View>
      <Text variant="display">Meus horários</Text>
      {mine.isError ? <Banner tone="error">{mine.error.message}</Banner> : null}
      {cancel.error ? <Banner tone="error" testID="cancel-error">{cancel.error.message}</Banner> : null}
      {mine.data && items.length === 0 ? <Text>Você ainda não tem horários. Abra o link da sua barbearia para agendar.</Text> : null}
      {upcoming.map((a) => (
        <Card key={a.id} a={a}>
          {a.cancelUntil ? (
            confirming === a.id ? (
              <View style={{ gap: space.sm }}>
                <Button testID={`cancel-confirm-${a.id}`} variant="danger" label="Sim, cancelar" loading={cancel.isPending} onPress={() => cancel.mutate(a.id, { onSuccess: () => setConfirming(null) })} />
                <Button variant="ghost" label="Manter horário" onPress={() => setConfirming(null)} />
              </View>
            ) : (
              <Button testID={`cancel-${a.id}`} variant="secondary" label="Cancelar horário" onPress={() => setConfirming(a.id)} />
            )
          ) : (
            <Text variant="small">Para cancelar agora, fale com a barbearia{a.organization.phone ? ` (${a.organization.phone})` : ""}.</Text>
          )}
        </Card>
      ))}
      {past.length ? (
        <View style={{ gap: space.sm }}>
          <Text variant="label">Anteriores e cancelados</Text>
          {past.map((a) => (
            <Card key={a.id} a={a} dim />
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

function Card({ a, dim, children }: { a: MyAppointment; dim?: boolean; children?: React.ReactNode }) {
  return (
    <View style={[styles.card, dim && { opacity: 0.65 }]} testID={`mine-${a.startTime}`}>
      <Pressable role="link" onPress={() => router.push(`/b/${a.organization.slug}` as never)}>
        <Text variant="small">{a.organization.name}</Text>
      </Pressable>
      <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.text }}>
        {dayLabel(a.date)}, {a.startTime}
      </Text>
      <Text variant="small">
        {a.services.map((s) => s.name).join(" + ")} · com {a.barberName} · {formatBRL(a.totalPriceCents)}
      </Text>
      <Tag tone={a.status === "confirmed" ? "accent" : "neutral"} testID={`mine-status-${a.startTime}`}>
        {APPOINTMENT_STATUS_LABEL[a.status]}
      </Tag>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.lg, gap: 6 },
});
