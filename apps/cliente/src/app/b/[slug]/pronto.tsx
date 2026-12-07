import { Link, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import { registerPush } from "@/features/push";
import { dayLabel, usePublicOrg } from "@/features/booking";
import { Banner, Button, colors, Icon, Screen, space, Text } from "@/ui";

export default function Done() {
  const { slug, status, barbeiro, t } = useLocalSearchParams<{ slug: string; status: string; barbeiro: string; t: string }>();
  const org = usePublicOrg(slug);
  const tz = org.data?.timezone;
  const when = new Date(t);
  const date = when.toLocaleDateString("en-CA", { timeZone: tz });
  const time = when.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: tz });
  // Momento certo para pedir permissão de aviso: acabou de marcar e quer o lembrete.
  useEffect(() => {
    void registerPush({ ask: true });
  }, []);
  return (
    <Screen>
      <View style={{ alignItems: "center", gap: space.md, paddingTop: space.xxl }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}>
          <Icon name="check" size={36} color={colors.onAccent} strokeWidth={3} />
        </View>
        <Text variant="display" style={{ textAlign: "center" }} testID="done-title">
          {status === "pending" ? "Pedido enviado" : "Horário marcado"}
        </Text>
        <Text style={{ textAlign: "center" }}>
          {dayLabel(date)}, {time} com {barbeiro} na {org.data?.name ?? "barbearia"}.
        </Text>
      </View>
      {status === "pending" ? <Banner tone="info">A barbearia confirma o horário em breve. Acompanhe em Meus horários.</Banner> : null}
      <Link href="/horarios" asChild>
        <Button testID="go-mine" label="Ver meus horários" />
      </Link>
      <Link href={`/b/${slug}` as never} asChild>
        <Button variant="ghost" label="Agendar outro" />
      </Link>
    </Screen>
  );
}
