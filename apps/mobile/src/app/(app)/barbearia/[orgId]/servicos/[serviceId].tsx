import { Link, router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { ServiceForm } from "@/features/ServiceForm";
import { useServices, useUpdateService } from "@/features/services";
import { Banner, Brand, Button, Screen, Text } from "@/ui";

export default function EditService() {
  const { orgId, serviceId } = useLocalSearchParams<{ orgId: string; serviceId: string }>();
  const services = useServices(orgId);
  const update = useUpdateService(orgId);
  const service = services.data?.find((s) => s.id === serviceId);
  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Brand />
        <Link href={{ pathname: "/barbearia/[orgId]/servicos", params: { orgId } }} asChild>
          <Button variant="ghost" label="Cancelar" />
        </Link>
      </View>
      <Text variant="display">Editar serviço</Text>
      {services.isPending ? <Text>Carregando…</Text> : null}
      {services.data && !service ? <Banner tone="error">Serviço não encontrado.</Banner> : null}
      {service ? (
        <ServiceForm
          initial={service}
          showActive
          submitLabel="Salvar alterações"
          submitting={update.isPending}
          onSubmit={async (v) => {
            await update.mutateAsync({ id: service.id, input: v });
            router.replace({ pathname: "/barbearia/[orgId]/servicos", params: { orgId } });
          }}
        />
      ) : null}
    </Screen>
  );
}
