import { router, useLocalSearchParams } from "expo-router";
import { goBack } from "@/features/session";
import { ServiceForm } from "@/features/ServiceForm";
import { useServices, useUpdateService } from "@/features/services";
import { Banner, Screen, ScreenHeader, Text } from "@/ui";

export default function EditService() {
  const { orgId, serviceId } = useLocalSearchParams<{ orgId: string; serviceId: string }>();
  const services = useServices(orgId);
  const update = useUpdateService(orgId);
  const service = services.data?.find((s) => s.id === serviceId);
  return (
    <Screen>
      <ScreenHeader title={"Editar serviço"} onBack={() => goBack(`/barbearia/${orgId}/mais/servicos`)} backLabel="Cancelar" />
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
            router.dismissTo(`/barbearia/${orgId}/mais/servicos` as never);
          }}
        />
      ) : null}
    </Screen>
  );
}
