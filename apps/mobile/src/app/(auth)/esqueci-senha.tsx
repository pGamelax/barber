import { Link } from "expo-router";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { appUrl } from "@/lib/links";
import { authErrorMessage } from "@/lib/messages";
import { Banner, Brand, Button, Screen, Stack, Text, TextField } from "@/ui";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("E-mail inválido.");
      return;
    }
    setLoading(true);
    const { error: err } = await authClient.requestPasswordReset({ email: email.trim(), redirectTo: appUrl("/nova-senha") });
    setLoading(false);
    if (err) setError(authErrorMessage(err));
    else setSent(true);
  }

  return (
    <Screen>
      <Brand />
      <Stack gap={8}>
        <Text variant="display">Esqueci minha senha</Text>
        <Text>Informe o e-mail da conta. Se ele estiver cadastrado, enviamos um link para criar uma nova senha.</Text>
      </Stack>
      {sent ? <Banner tone="success">Pronto. Se houver uma conta com esse e-mail, o link chega em instantes.</Banner> : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Stack>
        <TextField label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" inputMode="email" autoComplete="email" />
        <Button label="Enviar link" onPress={submit} loading={loading} />
        <Link href="/entrar" asChild>
          <Button variant="ghost" label="Voltar para entrar" />
        </Link>
      </Stack>
    </Screen>
  );
}
