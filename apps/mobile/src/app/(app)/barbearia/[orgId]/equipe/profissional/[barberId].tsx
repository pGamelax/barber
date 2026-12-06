import { router, useLocalSearchParams } from "expo-router";
import { BarberPhoto } from "@/features/BarberPhoto";
import { goBack } from "@/features/session";
import { BarberForm } from "@/features/BarberForm";
import { useSetBarberServices, useTeam, useUpdateBarber } from "@/features/team";
import { Banner, Screen, ScreenHeader, Text } from "@/ui";

export default function EditBarber() {
  const { orgId, barberId } = useLocalSearchParams<{ orgId: string; barberId: string }>();
  const team = useTeam(orgId);
  const update = useUpdateBarber(orgId);
  const setServices = useSetBarberServices(orgId);
  const barber = team.data?.barbers.find((b) => b.id === barberId);

  return (
    <Screen>
      <ScreenHeader title={"Editar profissional"} onBack={() => goBack(`/barbearia/${orgId}/equipe`)} backLabel="Cancelar" />
      {team.isPending ? <Text>Carregando…</Text> : null}
      {team.isError || (team.data && !barber) ? <Banner tone="error">Profissional não encontrado.</Banner> : null}
      {barber ? <BarberPhoto orgId={orgId} barberId={barber.id} name={barber.displayName} photoId={barber.photoId} /> : null}
      {barber ? (
        <BarberForm
          orgId={orgId}
          initial={barber}
          showStatus
          submitLabel="Salvar"
          submitting={update.isPending || setServices.isPending}
          onSubmit={async (v) => {
            const changed = Object.fromEntries(
              (["displayName", "bio", "isActive", "acceptsOnlineBooking"] as const).filter((k) => v[k] !== barber[k]).map((k) => [k, v[k]]),
            );
            if (Object.keys(changed).length) await update.mutateAsync({ id: barber.id, input: changed });
            const before = [...barber.serviceIds].sort().join();
            if ([...v.serviceIds].sort().join() !== before) await setServices.mutateAsync({ id: barber.id, serviceIds: v.serviceIds });
            router.dismissTo(`/barbearia/${orgId}/equipe` as never);
          }}
        />
      ) : null}
    </Screen>
  );
}
