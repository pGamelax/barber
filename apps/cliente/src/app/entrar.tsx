import { Link, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { takeReturnTo } from "@/features/booking";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/messages";
import { Banner, Brand, Button, Screen, Stack, Text, TextField } from "@/ui";

export default function SignIn() {
  const params = useLocalSearchParams<{ verificado?: string }>();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError(null);
    setInfo(null);
    if (!email.trim() || !password) return setError("Preencha e-mail e senha.");
    setLoading(true);
    const { error: err } = await authClient.signIn.email({ email: email.trim(), password });
    setLoading(false);
    if (err) {
      if (err.code === "EMAIL_NOT_VERIFIED") return setInfo("Confirme seu e-mail pelo link que enviamos e depois entre de novo.");
      return setError(authErrorMessage(err));
    }
    // Volta para onde a pessoa estava (ex.: confirmar o agendamento).
    router.replace(((await takeReturnTo()) ?? "/") as never);
  }

  return (
    <Screen>
      <Brand />
      <Stack gap={8}>
        <Text variant="display">Entrar</Text>
        <Text>Para confirmar seu horário e acompanhar seus agendamentos.</Text>
      </Stack>
      {params.verificado ? <Banner tone="success">E-mail confirmado. Agora é só entrar.</Banner> : null}
      {info ? <Banner tone="info" testID="signin-info">{info}</Banner> : null}
      {error ? <Banner tone="error" testID="signin-error">{error}</Banner> : null}
      <Stack>
        <TextField testID="email" label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" inputMode="email" />
        <TextField testID="password" label="Senha" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" onSubmitEditing={submit} />
        <Button testID="signin-submit" label="Entrar" onPress={submit} loading={loading} />
      </Stack>
      <Stack gap={4}>
        <Text variant="small">Primeira vez?</Text>
        <Link href="/criar-conta" asChild>
          <Button testID="go-signup" variant="secondary" label="Criar conta" />
        </Link>
      </Stack>
    </Screen>
  );
}
