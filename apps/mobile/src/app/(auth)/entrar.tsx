import { Link, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/messages";
import { Banner, Brand, Button, Screen, Stack, Text, TextField } from "@/ui";

export default function SignIn() {
  const params = useLocalSearchParams<{ verificado?: string; senha?: string }>();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError(null);
    if (!email.trim() || !password) {
      setError("Preencha e-mail e senha.");
      return;
    }
    setLoading(true);
    const { error: err } = await authClient.signIn.email({ email: email.trim(), password });
    setLoading(false);
    if (err) {
      if (err.code === "EMAIL_NOT_VERIFIED") {
        router.push({ pathname: "/confirme-email", params: { email: email.trim() } });
        return;
      }
      setError(authErrorMessage(err));
    }
    // Com sucesso, a sessão muda e o guard leva para a área logada.
  }

  return (
    <Screen>
      <Brand />
      <Stack gap={8}>
        <Text variant="display">Entrar</Text>
        <Text>Agende seu horário ou cuide da sua barbearia.</Text>
      </Stack>
      {params.verificado ? <Banner tone="success">E-mail confirmado. Agora é só entrar.</Banner> : null}
      {params.senha ? <Banner tone="success">Senha alterada. Entre com a nova senha.</Banner> : null}
      {error ? <Banner tone="error" testID="signin-error">{error}</Banner> : null}
      <Stack>
        <TextField
          testID="email"
          label="E-mail"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          inputMode="email"
          textContentType="emailAddress"
        />
        <TextField
          testID="password"
          label="Senha"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          onSubmitEditing={submit}
        />
        <Button testID="signin-submit" label="Entrar" onPress={submit} loading={loading} />
        <Link href="/esqueci-senha" asChild>
          <Button variant="ghost" label="Esqueci minha senha" />
        </Link>
      </Stack>
      <Stack gap={4}>
        <Text variant="small">Ainda não tem conta?</Text>
        <Link href="/criar-conta" asChild>
          <Button testID="go-signup" variant="secondary" label="Criar conta" />
        </Link>
      </Stack>
    </Screen>
  );
}
