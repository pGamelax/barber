import { Link, router } from "expo-router";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { appUrl } from "@/lib/links";
import { authErrorMessage } from "@/lib/messages";
import { Banner, Brand, Button, Screen, Stack, Text, TextField } from "@/ui";

export default function SignUp() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string; form?: string }>({});
  const [loading, setLoading] = useState(false);

  async function submit() {
    const next: typeof errors = {};
    if (name.trim().length < 2) next.name = "Informe seu nome.";
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) next.email = "E-mail inválido.";
    if (password.length < 8) next.password = "Use pelo menos 8 caracteres.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setLoading(true);
    const { error } = await authClient.signUp.email({
      name: name.trim(),
      email: email.trim(),
      password,
      callbackURL: appUrl("/entrar?verificado=1"),
    });
    setLoading(false);
    if (error) {
      setErrors({ form: authErrorMessage(error) });
      return;
    }
    router.replace({ pathname: "/confirme-email", params: { email: email.trim() } });
  }

  return (
    <Screen>
      <Brand />
      <Stack gap={8}>
        <Text variant="display">Criar conta</Text>
        <Text>Para donos, gerentes e barbeiros. Recebeu um convite? Use o mesmo e-mail do convite.</Text>
      </Stack>
      {errors.form ? <Banner tone="error" testID="signup-error">{errors.form}</Banner> : null}
      <Stack>
        <TextField testID="name" label="Nome" value={name} onChangeText={setName} autoComplete="name" textContentType="name" error={errors.name} />
        <TextField
          testID="email"
          label="E-mail"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          inputMode="email"
          error={errors.email}
        />
        <TextField
          testID="password"
          label="Senha"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="new-password"
          textContentType="newPassword"
          hint="Mínimo de 8 caracteres."
          error={errors.password}
          onSubmitEditing={submit}
        />
        <Button testID="signup-submit" label="Criar conta" onPress={submit} loading={loading} />
      </Stack>
      <Link href="/entrar" asChild>
        <Button variant="ghost" label="Já tenho conta" />
      </Link>
    </Screen>
  );
}
