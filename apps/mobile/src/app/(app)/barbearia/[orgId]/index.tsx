import { Link, router, useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";
import { useOrganization } from "@/features/organizations";
import { Banner, Brand, Button, Card, colors, radius, Screen, space, Stack, Text, useIsWide } from "@/ui";

/** Painel da barbearia. Agenda e horários chegam nas próximas entregas. */
export default function OrganizationHome() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const org = useOrganization(orgId);
  const wide = useIsWide();

  const modules = [
    { title: "Agenda", text: "Atendimentos do dia, da semana e do mês.", phase: "Fase 3" },
    { title: "Horários", text: "Funcionamento, jornada de cada profissional e folgas.", phase: "Fase 2" },
    { title: "Clientes", text: "Histórico e contato de quem já veio.", phase: "Fase 2" },
  ];

  return (
    <Screen width="wide">
      <View style={styles.header}>
        <Brand />
        <Link href="/" asChild>
          <Button variant="ghost" label="Trocar de contexto" />
        </Link>
      </View>

      {org.isPending ? <Text>Carregando…</Text> : null}
      {org.isError ? <Banner tone="error">Barbearia não encontrada ou sem acesso.</Banner> : null}
      {org.data ? (
        <>
          <Stack gap={8}>
            <View style={styles.titleRow}>
              <Text variant="display" testID="org-title">{org.data.name}</Text>
              <View style={styles.pill}>
                <Text variant="small" style={{ color: colors.accent, fontWeight: "700" }}>
                  Teste grátis
                </Text>
              </View>
            </View>
            <Text variant="small">
              Página de agendamento: …/barbearia/{org.data.slug} · {org.data.isPublished ? "publicada" : "ainda não publicada"}
            </Text>
            {org.data.addressLine ? (
              <Text variant="small" testID="org-address">
                {org.data.addressLine}
                {org.data.addressNumber ? `, ${org.data.addressNumber}` : ""}
                {org.data.district ? ` · ${org.data.district}` : ""}
                {org.data.city ? ` · ${org.data.city}` : ""}
                {org.data.state ? `/${org.data.state}` : ""}
              </Text>
            ) : null}
          </Stack>

          <View style={[styles.grid, wide && styles.gridWide]}>
            <View style={[styles.cell, wide && styles.cellWide]}>
              <Card
                testID="go-settings"
                accessibilityLabel="Dados e regras da barbearia"
                onPress={() => router.push({ pathname: "/barbearia/[orgId]/configuracoes", params: { orgId: org.data.id } })}
              >
                <Text variant="eyebrow">{org.data.myRole === "owner" ? "Configurar" : "Consultar"}</Text>
                <Text variant="title">Dados e regras</Text>
                <Text variant="small">Contato, endereço, link de agendamento, regras e permissões da equipe.</Text>
              </Card>
            </View>
            <View style={[styles.cell, wide && styles.cellWide]}>
              <Card
                testID="go-services"
                accessibilityLabel="Serviços da barbearia"
                onPress={() => router.push({ pathname: "/barbearia/[orgId]/servicos", params: { orgId: org.data.id } })}
              >
                <Text variant="eyebrow">{org.data.myRole === "barber" ? "Consultar" : "Cadastrar"}</Text>
                <Text variant="title">Serviços</Text>
                <Text variant="small">Cortes, barba e combos, com preço, duração e ordem de exibição.</Text>
              </Card>
            </View>
            {org.data.myRole !== "barber" ? (
              <View style={[styles.cell, wide && styles.cellWide]}>
                <Card
                  testID="go-team"
                  accessibilityLabel="Equipe da barbearia"
                  onPress={() => router.push({ pathname: "/barbearia/[orgId]/equipe", params: { orgId: org.data.id } })}
                >
                  <Text variant="eyebrow">Gerenciar</Text>
                  <Text variant="title">Equipe</Text>
                  <Text variant="small">Profissionais, convites, funções e os serviços de cada um.</Text>
                </Card>
              </View>
            ) : null}
            {modules.map((m) => (
              <View key={m.title} style={[styles.cell, wide && styles.cellWide]}>
                <Card>
                  <Text variant="eyebrow" style={{ color: colors.muted }}>
                    Em breve · {m.phase}
                  </Text>
                  <Text variant="title">{m.title}</Text>
                  <Text variant="small">{m.text}</Text>
                </Card>
              </View>
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.md, flexWrap: "wrap" },
  pill: { backgroundColor: colors.accentSoft, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 2 },
  grid: { gap: space.lg },
  gridWide: { flexDirection: "row", flexWrap: "wrap" },
  cell: {},
  cellWide: { flexBasis: "48%", flexGrow: 1 },
});
