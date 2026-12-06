import { Link } from "expo-router";
import { Brand, Button, Card, Screen, Text } from "@/ui";

/** Área do cliente. O agendamento chega na Fase 3 (link próprio de cada barbearia, ADR-030). */
export default function CustomerHome() {
  return (
    <Screen>
      <Brand />
      <Text variant="display">Agendar</Text>
      <Card>
        <Text variant="eyebrow">Em breve · Fase 3</Text>
        <Text variant="title">Seus horários em poucos toques</Text>
        <Text variant="small">
          Você vai abrir o link da sua barbearia, escolher serviço, profissional e horário, e acompanhar seus agendamentos por aqui.
        </Text>
      </Card>
      <Link href="/" asChild>
        <Button variant="secondary" label="Voltar" />
      </Link>
    </Screen>
  );
}
