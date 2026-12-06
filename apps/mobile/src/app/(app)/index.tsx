import { router } from "expo-router";
import { useEffect, useRef } from "react";
import { ActivityIndicator, View } from "react-native";
import { useContexts } from "@/features/organizations";
import { authClient } from "@/lib/auth-client";
import { getLastOrg } from "@/lib/last-org";
import { takePendingInvite } from "@/lib/pending-invite";
import { Banner, Brand, Button, Card, colors, IconButton, Screen, space, Stack, Text } from "@/ui";

/**
 * Início do app de gestão (ADR-040): retoma um convite pendente; senão abre a última
 * barbearia usada neste aparelho (ou a primeira). Sem barbearia, convida a cadastrar.
 */
export default function Home() {
  const { data: session } = authClient.useSession();
  const contexts = useContexts();
  const routed = useRef(false);
  const orgs = contexts.data?.organizations;

  useEffect(() => {
    if (routed.current || !orgs) return;
    routed.current = true;
    void (async () => {
      const token = await takePendingInvite();
      if (token) return router.push({ pathname: "/convite", params: { token } });
      if (!orgs.length) return;
      const last = await getLastOrg();
      const target = orgs.find((o) => o.organizationId === last) ?? orgs[0]!;
      router.replace(`/barbearia/${target.organizationId}` as never);
    })();
  }, [orgs]);

  if (contexts.isError) {
    return (
      <Screen>
        <Brand />
        <Banner tone="error">Não foi possível carregar suas barbearias. Verifique a conexão e tente de novo.</Banner>
        <Button label="Tentar de novo" onPress={() => void contexts.refetch()} />
      </Screen>
    );
  }
  if (!orgs || orgs.length) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const firstName = session?.user.name.split(" ")[0] ?? "";
  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Brand />
        <IconButton icon="user" label="Minha conta" onPress={() => router.push("/conta")} testID="go-account" />
      </View>
      <Stack gap={space.sm}>
        <Text variant="display" testID="greeting">
          Olá, {firstName}
        </Text>
        <Text>Este é o app de gestão da sua barbearia: agenda, serviços e equipe num lugar só.</Text>
      </Stack>
      <Card onPress={() => router.push("/nova-barbearia")} testID="ctx-new-org" accessibilityLabel="Cadastrar minha barbearia">
        <Text variant="eyebrow">Para donos</Text>
        <Text variant="title">Cadastrar minha barbearia</Text>
        <Text variant="small">14 dias de teste grátis, sem cartão.</Text>
      </Card>
      <Text variant="small">Trabalha numa barbearia? Abra o link do convite que chegou no seu e-mail.</Text>
    </Screen>
  );
}
