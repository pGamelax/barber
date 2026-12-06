import { useLocalSearchParams } from "expo-router";
import { AppointmentDetailBody } from "@/features/AppointmentDetail";
import { goBack } from "@/features/session";
import { Screen, ScreenHeader } from "@/ui";

export default function AppointmentDetail() {
  const { orgId, appointmentId, data } = useLocalSearchParams<{ orgId: string; appointmentId: string; data: string }>();
  const back = () => goBack(`/barbearia/${orgId}/agenda?data=${data}`);
  return (
    <Screen>
      <ScreenHeader title="Agendamento" onBack={back} />
      <AppointmentDetailBody orgId={orgId} date={data} appointmentId={appointmentId} onDone={back} />
    </Screen>
  );
}
