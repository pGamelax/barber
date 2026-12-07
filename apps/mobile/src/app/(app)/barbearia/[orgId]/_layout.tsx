import { useLocalSearchParams } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useEffect } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FLOATING_BAR_HEIGHT, OrgTabBar } from "@/features/OrgTabBar";
import { useOrganization } from "@/features/organizations";
import { saveLastOrg } from "@/lib/last-org";
import { colors, space, TabBarInsetContext, useIsWide } from "@/ui";

/** Abas da barbearia (ADR-041). Barbeiro não vê Clientes nem Equipe. */
export default function OrgLayout() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const org = useOrganization(orgId);
  const wide = useIsWide();
  const insets = useSafeAreaInsets();
  // Barbeiro vê a aba Clientes só com quem já atendeu (P-21, ADR-050).
  const hidden = org.data?.myRole === "barber" ? ["equipe", "financeiro"] : [];

  useEffect(() => {
    if (org.data) void saveLastOrg(org.data.id);
  }, [org.data]);

  const inset = wide ? 0 : FLOATING_BAR_HEIGHT + Math.max(insets.bottom, space.md);
  return (
    <TabBarInsetContext.Provider value={inset}>
      <Tabs
        backBehavior="history"
        tabBar={(props) => <OrgTabBar {...props} orgId={orgId} orgName={org.data?.name} hidden={hidden} wide={wide} />}
        screenOptions={{ headerShown: false, tabBarPosition: wide ? "left" : "bottom", sceneStyle: { backgroundColor: colors.bg } }}
      >
        <Tabs.Screen name="index" options={{ title: "Hoje" }} />
        <Tabs.Screen name="agenda" options={{ title: "Agenda" }} />
        <Tabs.Screen name="clientes" options={{ title: "Clientes" }} />
        <Tabs.Screen name="financeiro" options={{ title: "Financeiro" }} />
        <Tabs.Screen name="equipe" options={{ title: "Equipe" }} />
        <Tabs.Screen name="mais" options={{ title: "Mais" }} />
      </Tabs>
    </TabBarInsetContext.Provider>
  );
}
