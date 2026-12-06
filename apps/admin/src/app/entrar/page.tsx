"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { authClient, authError } from "@/lib/auth";
import { Alert, Button, Field, Shell, Title } from "../ui";

export default function SignIn() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setError(null);
    setLoading(true);
    const { data, error: err } = await authClient.signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    setLoading(false);
    if (err) return setError(authError(err));
    // Com 2FA ativo, o Better Auth não cria a sessão: pede o código primeiro.
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) return router.push("/codigo/");
    router.push("/");
  }

  return (
    <Shell>
      <Title>Entrar</Title>
      <p className="mt-2 mb-6 text-muted">Acesso restrito à equipe da plataforma.</p>
      {error ? <Alert>{error}</Alert> : null}
      <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
        <Field label="E-mail" name="email" type="email" autoComplete="email" required data-testid="email" />
        <Field label="Senha" name="password" type="password" autoComplete="current-password" required data-testid="password" />
        <Button type="submit" disabled={loading} data-testid="signin">
          {loading ? "Entrando…" : "Entrar"}
        </Button>
      </form>
    </Shell>
  );
}
