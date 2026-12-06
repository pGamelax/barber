import { Link, router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { BarberForm } from "@/features/BarberForm";
import { useCreateBarber } from "@/features/team";
import { authClient } from "@/lib/auth-client";
import { Brand, Button, Screen, Text } from "@/ui";

/** Cadastra profissional sem app (P-13) ou o próprio perfil ("eu também atendo", ?eu=1). */
export default function NewBarber() {
  const { orgId, eu } = useLocalSearchParams<{ orgId: string; eu?: string }>();
  const self = eu === "1";
  const { data: session } = authClient.useSession();
  const create = useCreateBarber(orgId);
  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Brand />
        <Link href={{ pathname: "/barbearia/[orgId]/equipe", params: { orgId } }} asChild>
          <Button variant="ghost" label="Cancelar" />
        </Link>
      </View>
      <Text variant="display">{self ? "Eu também atendo" : "Novo profissional"}</Text>
      <Text variant="small">
        {self
          ? "Cria o seu perfil de profissional: você passa a aparecer na agenda e para os clientes."
          : "Para quem não vai usar o app. A agenda dele fica com você e com a equipe; se quiser, convide depois para ele ter acesso."}
      </Text>
      <BarberForm
        orgId={orgId}
        defaultName={self ? (session?.user.name ?? "") : ""}
        submitLabel={self ? "Criar meu perfil" : "Cadastrar profissional"}
        submitting={create.isPending}
        onSubmit={async (v) => {
          await create.mutateAsync({ displayName: v.displayName, bio: v.bio, serviceIds: v.serviceIds, linkSelf: self });
          router.replace({ pathname: "/barbearia/[orgId]/equipe", params: { orgId } });
        }}
      />
    </Screen>
  );
}
