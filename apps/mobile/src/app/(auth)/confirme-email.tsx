import { Link, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { appUrl } from "@/lib/links";
import { authErrorMessage } from "@/lib/messages";
import { Banner, Brand, Button, Card, Screen, Stack, Text } from "@/ui";

export default function ConfirmEmail() {
  const { email } = useLocalSearchParams<{ email?: string }>();
  const [status, setStatus] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  async function resend() {
    if (!email) return;
    setLoading(true);
    const { error } = await authClient.sendVerificationEmail({ email, callbackURL: appUrl("/entrar?verificado=1") });
    setLoading(false);
    setStatus(error ? { tone: "error", text: authErrorMessage(error) } : { tone: "success", text: "Enviamos um novo link." });
  }

  return (
    <Screen>
      <Brand />
      <Card testID="confirm-email">
        <Text variant="title">Confirme seu e-mail</Text>
        <Text>
          Enviamos um link para {email ? <Text style={{ fontWeight: "700" }}>{email}</Text> : "o seu e-mail"}. Abra o link para ativar a
          conta. Ele vale por 1 hora.
        </Text>
        <Text variant="small">Não chegou? Veja a caixa de spam ou peça um novo envio.</Text>
      </Card>
      {status ? <Banner tone={status.tone}>{status.text}</Banner> : null}
      <Stack>
        <Button variant="secondary" label="Reenviar link" onPress={resend} loading={loading} disabled={!email} />
        <Link href="/entrar" asChild>
          <Button variant="ghost" label="Voltar para entrar" />
        </Link>
      </Stack>
    </Screen>
  );
}
