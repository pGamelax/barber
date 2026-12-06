import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { roleLabel, useContexts } from "@/features/organizations";
import { goBack } from "@/features/session";
import { getLastOrg } from "@/lib/last-org";
import { useQuery } from "@tanstack/react-query";
import { Banner, colors, fonts, Icon, initials, radius, Screen, ScreenHeader, space, Text } from "@/ui";

/** Troca de barbearia (para quem trabalha em mais de uma) e cadastro de outra. */
export default function SwitchOrganization() {
  const contexts = useContexts();
  const last = useQuery({ queryKey: ["last-org"], queryFn: getLastOrg, staleTime: 0 });
  const orgs = contexts.data?.organizations ?? [];

  return (
    <Screen>
      <ScreenHeader title="Suas barbearias" onBack={() => goBack()} />
      {contexts.isError ? <Banner tone="error">Não foi possível carregar suas barbearias.</Banner> : null}
      <View style={{ gap: space.sm }}>
        {orgs.map((o) => {
          const current = o.organizationId === last.data;
          return (
            <Pressable
              key={o.organizationId}
              testID={`ctx-org-${o.organizationSlug}`}
              role="button"
              aria-label={`Abrir ${o.organizationName}`}
              onPress={() => router.replace(`/barbearia/${o.organizationId}` as never)}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceRaised }]}
            >
              <View style={styles.mark}>
                <Text style={{ fontFamily: fonts.display, fontSize: 14, color: colors.bg }}>{initials(o.organizationName.replace(/^barbearia\s+/i, ""))}</Text>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontWeight: "600", fontSize: 16, color: colors.text }}>{o.organizationName}</Text>
                <Text variant="small">{roleLabel[o.role]}</Text>
              </View>
              {current ? <Icon name="check" size={20} color={colors.accent} strokeWidth={2.6} /> : <Icon name="chevron" size={18} color={colors.muted} />}
            </Pressable>
          );
        })}
        <Pressable
          testID="ctx-new-org"
          role="button"
          aria-label="Cadastrar outra barbearia"
          onPress={() => router.push("/nova-barbearia")}
          style={({ pressed }) => [styles.row, styles.dashed, pressed && { backgroundColor: colors.surface }]}
        >
          <View style={[styles.mark, { backgroundColor: colors.surfaceRaised }]}>
            <Icon name="plus" size={20} color={colors.text} />
          </View>
          <Text style={{ fontWeight: "600", fontSize: 16, color: colors.text, flex: 1 }}>Cadastrar outra barbearia</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, minHeight: 72 },
  dashed: { backgroundColor: "transparent", borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.lineStrong },
  mark: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.cream, alignItems: "center", justifyContent: "center" },
});
