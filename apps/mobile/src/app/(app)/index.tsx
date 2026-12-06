import { Link, router } from "expo-router";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { authClient } from "@/lib/auth-client";
import { takePendingInvite } from "@/lib/pending-invite";
import { roleLabel, useContexts } from "@/features/organizations";
import { Banner, Brand, Button, Card, colors, Screen, space, Stack, Text, useIsWide } from "@/ui";

/** Seletor de contexto: agendar como cliente ou entrar numa barbearia onde a pessoa trabalha. */
export default function Home() {
  const { data: session } = authClient.useSession();
  const contexts = useContexts();
  const wide = useIsWide();
  const firstName = session?.user.name.split(" ")[0] ?? "";
  const orgs = contexts.data?.organizations ?? [];

  // Convite aberto antes do login: retoma depois de entrar.
  useEffect(() => {
    void takePendingInvite().then((token) => {
      if (token) router.push({ pathname: "/convite", params: { token } });
    });
  }, []);

  return (
    <Screen width="wide">
      <View style={styles.header}>
        <Brand />
        <Link href="/conta" asChild>
          <Button variant="ghost" label="Minha conta" testID="go-account" />
        </Link>
      </View>
      <Stack gap={8}>
        <Text variant="display" testID="greeting">Olá, {firstName}</Text>
        <Text>Como você quer usar o app agora?</Text>
      </Stack>

      <View style={[styles.grid, wide && styles.gridWide]}>
        <View style={[styles.cell, wide && styles.cellWide]}>
          <Card onPress={() => router.push("/cliente")} testID="ctx-customer" accessibilityLabel="Agendar um horário">
            <Text variant="eyebrow">Cliente</Text>
            <Text variant="title">Agendar um horário</Text>
            <Text variant="small">Encontre sua barbearia, escolha o serviço e o profissional.</Text>
          </Card>
        </View>

        {orgs.map((o) => (
          <View style={[styles.cell, wide && styles.cellWide]} key={o.organizationId}>
            <Card
              testID={`ctx-org-${o.organizationSlug}`}
              accessibilityLabel={`Abrir ${o.organizationName}`}
              onPress={() => router.push({ pathname: "/barbearia/[orgId]", params: { orgId: o.organizationId } })}
            >
              <Text variant="eyebrow">{roleLabel[o.role]}</Text>
              <Text variant="title">{o.organizationName}</Text>
              <Text variant="small">Agenda, serviços e equipe da barbearia.</Text>
            </Card>
          </View>
        ))}

        <View style={[styles.cell, wide && styles.cellWide]}>
          <Card onPress={() => router.push("/nova-barbearia")} testID="ctx-new-org" accessibilityLabel="Cadastrar minha barbearia">
            <Text variant="eyebrow" style={{ color: colors.muted }}>
              Para donos
            </Text>
            <Text variant="title">Cadastrar minha barbearia</Text>
            <Text variant="small">14 dias de teste grátis, sem cartão.</Text>
          </Card>
        </View>
      </View>

      {contexts.isError ? <Banner tone="error">Não foi possível carregar suas barbearias. Puxe para atualizar ou tente mais tarde.</Banner> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  grid: { gap: space.lg },
  gridWide: { flexDirection: "row", flexWrap: "wrap" },
  cell: {},
  // flexBasis só no layout em linha: na coluna do celular ele viraria altura.
  cellWide: { flexGrow: 1, flexBasis: 300 },
});
