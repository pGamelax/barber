import { useLocalSearchParams } from "expo-router";
import { BarberPhoto } from "@/features/BarberPhoto";
import { useSchedule } from "@/features/schedule";
import { goBack } from "@/features/session";
import { Banner, Screen, ScreenHeader, Text } from "@/ui";

/** O próprio profissional troca a foto (qualquer função com perfil de profissional). */
export default function MyPhoto() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const schedule = useSchedule(orgId);
  const me = schedule.data?.barbers.find((b) => b.isMe);
  return (
    <Screen>
      <ScreenHeader title="Minha foto" onBack={() => goBack(`/barbearia/${orgId}/mais`)} backLabel="Voltar para Mais" />
      {schedule.isPending ? <Text>Carregando…</Text> : null}
      {schedule.data && !me ? <Banner tone="info">Você ainda não tem perfil de profissional nesta barbearia.</Banner> : null}
      {me ? <BarberPhoto orgId={orgId} barberId={me.id} name={me.displayName} photoId={me.photoId} /> : null}
    </Screen>
  );
}
