import { Link } from "expo-router";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { appUrl } from "@/lib/links";
import { authErrorMessage } from "@/lib/messages";
import { Banner, Brand, Button, Screen, Stack, Text, TextField } from "@/ui";

export default function SignUp() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError(null);
    if (name.trim().length < 2) return setError("Informe seu nome.");
    if (!email.includes("@")) return setError("Informe um e-mail válido.");
    if (password.length < 8) return setError("A senha precisa ter pelo menos 8 caracteres.");
    setLoading(true);
    const { error: err } = await authClient.signUp.email({ name: name.trim(), email: email.trim(), password, callbackURL: appUrl("/entrar?verificado=1") });
    setLoading(false);
    if (err) return setError(authErrorMessage(err));
    setSentTo(email.trim());
  }

  if (sentTo) {
    return (
      <Screen>
        <Brand />
        <Text variant="display">Confirme seu e-mail</Text>
        <Banner tone="info" testID="confirm-email">
          Enviamos um link para {sentTo}. Abra o link para confirmar e depois entre: seu horário escolhido continua guardado.
        </Banner>
        <Link href="/entrar" asChild>
          <Button variant="secondary" label="Já confirmei, entrar" />
        </Link>
      </Screen>
    );
  }
  return (
    <Screen>
      <Brand />
      <Stack gap={8}>
        <Text variant="display">Criar conta</Text>
        <Text>Uma conta para agendar em qualquer barbearia e ver seus horários.</Text>
      </Stack>
      {error ? <Banner tone="error" testID="signup-error">{error}</Banner> : null}
      <Stack>
        <TextField testID="name" label="Nome" value={name} onChangeText={setName} autoComplete="name" />
        <TextField testID="email" label="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" inputMode="email" />
        <TextField testID="password" label="Senha (mín. 8 caracteres)" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
        <Button testID="signup-submit" label="Criar conta" onPress={submit} loading={loading} />
      </Stack>
      <Link href="/entrar" asChild>
        <Button variant="ghost" label="Já tenho conta" />
      </Link>
    </Screen>
  );
}
