import { Link, router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { ServiceForm } from "@/features/ServiceForm";
import { useCreateService } from "@/features/services";
import { Brand, Button, Screen, Text } from "@/ui";

export default function NewService() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const create = useCreateService(orgId);
  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Brand />
        <Link href={{ pathname: "/barbearia/[orgId]/servicos", params: { orgId } }} asChild>
          <Button variant="ghost" label="Cancelar" />
        </Link>
      </View>
      <Text variant="display">Novo serviço</Text>
      <ServiceForm
        submitLabel="Cadastrar serviço"
        submitting={create.isPending}
        onSubmit={async (v) => {
          await create.mutateAsync(v);
          router.replace({ pathname: "/barbearia/[orgId]/servicos", params: { orgId } });
        }}
      />
    </Screen>
  );
}
