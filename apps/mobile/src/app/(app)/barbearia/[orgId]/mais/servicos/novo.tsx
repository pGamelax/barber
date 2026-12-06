import { router, useLocalSearchParams } from "expo-router";
import { goBack } from "@/features/session";
import { ServiceForm } from "@/features/ServiceForm";
import { useCreateService } from "@/features/services";
import { Screen, ScreenHeader } from "@/ui";

export default function NewService() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const create = useCreateService(orgId);
  return (
    <Screen>
      <ScreenHeader title={"Novo serviço"} onBack={() => goBack(`/barbearia/${orgId}/mais/servicos`)} backLabel="Cancelar" />
      <ServiceForm
        submitLabel="Cadastrar serviço"
        submitting={create.isPending}
        onSubmit={async (v) => {
          await create.mutateAsync(v);
          router.dismissTo(`/barbearia/${orgId}/mais/servicos` as never);
        }}
      />
    </Screen>
  );
}
