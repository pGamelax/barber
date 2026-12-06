import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/messages";
import { Banner, Brand, Button, Screen, Stack, Text, TextField } from "@/ui";

/** Destino do link de redefinição (?token=...). A API valida o token; aqui só coletamos a nova senha. */
export default function NewPassword() {
  const { token, error: linkError } = useLocalSearchParams<{ token?: string; error?: string }>();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(linkError ? authErrorMessage({ code: "INVALID_TOKEN" }) : null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError(null);
    if (password.length < 8) return setError("Use pelo menos 8 caracteres.");
    if (password !== confirm) return setError("As senhas não são iguais.");
    if (!token) return setError(authErrorMessage({ code: "INVALID_TOKEN" }));
    setLoading(true);
    const { error: err } = await authClient.resetPassword({ newPassword: password, token });
    setLoading(false);
    if (err) return setError(authErrorMessage(err));
    router.replace({ pathname: "/entrar", params: { senha: "1" } });
  }

  return (
    <Screen>
      <Brand />
      <Text variant="display">Nova senha</Text>
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Stack>
        <TextField label="Nova senha" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" hint="Mínimo de 8 caracteres." />
        <TextField label="Repita a nova senha" value={confirm} onChangeText={setConfirm} secureTextEntry autoComplete="new-password" onSubmitEditing={submit} />
        <Button label="Salvar nova senha" onPress={submit} loading={loading} disabled={!token} />
      </Stack>
    </Screen>
  );
}
