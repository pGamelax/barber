import { useLocalSearchParams } from "expo-router";
import { CustomerDetailBody } from "@/features/CustomerDetail";
import { useOrganization } from "@/features/organizations";
import { goBack } from "@/features/session";
import { Screen, ScreenHeader } from "@/ui";

/** Ficha do cliente no celular (no computador ela abre ao lado da lista). */
export default function CustomerScreen() {
  const { orgId, customerId } = useLocalSearchParams<{ orgId: string; customerId: string }>();
  const org = useOrganization(orgId);
  return (
    <Screen>
      <ScreenHeader title="Cliente" onBack={() => goBack(`/barbearia/${orgId}/clientes`)} backLabel="Voltar para Clientes" />
      <CustomerDetailBody orgId={orgId} id={customerId} canSchedule={org.data?.myRole !== "barber"} />
    </Screen>
  );
}
