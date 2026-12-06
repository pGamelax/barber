import { Link } from "expo-router";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { Banner, Brand, Button, Card, Screen, Stack, Text } from "@/ui";

export default function Account() {
  const { data: session } = authClient.useSession();
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    qc.clear();
    await authClient.signOut();
  }

  async function deleteAccount() {
    setError(null);
    setDeleting(true);
    try {
      await api("/v1/me", { method: "DELETE" });
      qc.clear();
      await authClient.signOut().catch(() => undefined);
      await authClient.getSession({ query: { disableCookieCache: true } }).catch(() => undefined);
    } catch (e) {
      if (e instanceof ApiError && e.code === "RECENT_LOGIN_REQUIRED") {
        setError("Por segurança, entre de novo e repita a exclusão nos próximos 15 minutos.");
      } else {
        setError(e instanceof Error ? e.message : "Algo deu errado.");
      }
      setDeleting(false);
    }
  }

  return (
    <Screen>
      <Brand />
      <Text variant="display">Minha conta</Text>
      <Card>
        <Text variant="label">Nome</Text>
        <Text>{session?.user.name}</Text>
        <Text variant="label">E-mail</Text>
        <Text testID="account-email">{session?.user.email}</Text>
      </Card>
      <Stack>
        <Button testID="signout" variant="secondary" label="Sair" onPress={signOut} />
        <Link href="/" asChild>
          <Button variant="ghost" label="Voltar" />
        </Link>
      </Stack>

      <Card>
        <Text variant="title">Excluir conta</Text>
        <Text variant="small">
          Apaga seus dados pessoais e encerra o acesso em todos os aparelhos. O histórico de atendimentos das barbearias continua, sem seu nome
          e contato. Se você é o único dono de uma barbearia, transfira a propriedade antes.
        </Text>
        {error ? <Banner tone="error">{error}</Banner> : null}
        {confirming ? (
          <Stack gap={8}>
            <Text variant="label">Tem certeza? Isso não pode ser desfeito.</Text>
            <Button testID="delete-confirm" variant="danger" label="Sim, excluir minha conta" onPress={deleteAccount} loading={deleting} />
            <Button variant="ghost" label="Cancelar" onPress={() => setConfirming(false)} />
          </Stack>
        ) : (
          <Button testID="delete-start" variant="secondary" label="Excluir minha conta" onPress={() => setConfirming(true)} />
        )}
      </Card>
    </Screen>
  );
}
