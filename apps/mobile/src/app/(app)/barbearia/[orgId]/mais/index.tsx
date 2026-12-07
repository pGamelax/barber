import { router, useLocalSearchParams } from "expo-router";
import { useSchedule } from "@/features/schedule";
import { View } from "react-native";
import { useOrganization } from "@/features/organizations";
import { useSignOut } from "@/features/session";
import { MenuRow, radius, Screen, ScreenHeader, space, Text } from "@/ui";

/** "Mais": o que se configura uma vez e depois quase não se usa. */
export default function More() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const org = useOrganization(orgId);
  const owner = org.data?.myRole === "owner";
  const barber = org.data?.myRole === "barber";
  const signOut = useSignOut();
  const schedule = useSchedule(orgId);
  const me = schedule.data?.barbers.find((b) => b.isMe);
  const go = (p: string) =>
    router.push(`/barbearia/${orgId}/mais${p}` as never);

  return (
    <Screen width="wide">
      <ScreenHeader title="Mais" eyebrow={org.data?.name} />
      <View style={{ gap: space.sm }}>
        <Text variant="label" style={{ color: "#C7BEAE" }}>
          Barbearia
        </Text>
        <View style={{ borderRadius: radius.lg, overflow: "hidden", gap: 1 }}>
          {!barber ? (
            <MenuRow
              testID="go-page"
              icon="store"
              title="Página de agendamento"
              hint={
                org.data?.isPublished
                  ? "No ar · compartilhar o link"
                  : "Publicar e compartilhar o link"
              }
              onPress={() => go("/pagina")}
            />
          ) : null}
          <MenuRow
            testID="go-services"
            icon="scissors"
            title="Serviços"
            hint={
              barber
                ? "Consultar preços e durações"
                : "Preço, duração e ordem de exibição"
            }
            onPress={() => go("/servicos")}
          />
          <MenuRow
            testID="go-hours"
            icon="calendar"
            title="Horários"
            hint={
              barber
                ? "Sua jornada, folgas e bloqueios"
                : "Funcionamento, jornadas, folgas e bloqueios"
            }
            onPress={() => go("/horarios")}
          />
          {!barber ? <MenuRow testID="go-billing" icon="check" title="Assinatura" hint="Teste grátis, plano e pagamento" onPress={() => go("/assinatura")} /> : null}
          <MenuRow
            testID="go-settings"
            icon="store"
            title="Dados e regras"
            hint={
              owner
                ? "Contato, endereço, regras de agendamento e permissões"
                : "Consultar contato, endereço e regras"
            }
            onPress={() => go("/configuracoes")}
          />
        </View>
      </View>
      <View style={{ gap: space.sm }}>
        <Text variant="label" style={{ color: "#C7BEAE" }}>
          Você
        </Text>
        <View style={{ borderRadius: radius.lg, overflow: "hidden", gap: 1 }}>
          {me ? (
            <MenuRow
              testID="go-my-photo"
              icon="user"
              title="Minha foto"
              hint="A foto que aparece na agenda e para os clientes"
              onPress={() => go("/perfil")}
            />
          ) : null}
          <MenuRow
            testID="go-account"
            icon="user"
            title="Minha conta"
            hint="Nome, e-mail, senha e exclusão da conta"
            onPress={() => router.push("/conta")}
          />
          <MenuRow
            testID="go-switch"
            icon="store"
            title="Trocar de barbearia"
            hint="Outra barbearia ou cadastrar uma nova"
            onPress={() => router.push("/barbearias")}
          />
          <MenuRow
            testID="signout"
            icon="logout"
            title="Sair"
            danger
            onPress={() => void signOut()}
          />
        </View>
      </View>
    </Screen>
  );
}
