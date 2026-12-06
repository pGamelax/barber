"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { authClient, authError } from "@/lib/auth";
import { Alert, Button, Field, Shell, Title } from "../ui";

/** Segunda etapa do login: código do app autenticador (TOTP). */
export default function TwoFactorCode() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code")).replace(/\s/g, "");
    setError(null);
    setLoading(true);
    const { error: err } = await authClient.twoFactor.verifyTotp({ code });
    setLoading(false);
    if (err) return setError(authError(err));
    router.push("/");
  }

  return (
    <Shell>
      <Title>Código de verificação</Title>
      <p className="mt-2 mb-6 text-muted">Abra o app autenticador e digite o código de 6 dígitos.</p>
      {error ? <Alert>{error}</Alert> : null}
      <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
        <Field label="Código" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} required autoFocus data-testid="code" />
        <Button type="submit" disabled={loading} data-testid="verify">
          {loading ? "Verificando…" : "Verificar"}
        </Button>
      </form>
    </Shell>
  );
}
