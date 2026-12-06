"use client";
import QRCode from "qrcode";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { authClient, authError } from "@/lib/auth";
import { Alert, Button, Field, Shell, Title } from "../ui";

/** Ativação obrigatória do 2FA para administradores (ARCHITECTURE §5, ADR-035). */
export default function EnableTwoFactor() {
  const router = useRouter();
  const [setup, setSetup] = useState<{ qr: string; secret: string; backupCodes: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function start(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { data, error: err } = await authClient.twoFactor.enable({ password: String(new FormData(e.currentTarget).get("password")) });
    setLoading(false);
    if (err || !data) return setError(authError(err));
    if (data.method !== "totp") return setError("Método de verificação inesperado.");
    const secret = new URL(data.totpURI).searchParams.get("secret") ?? "";
    setSetup({ qr: await QRCode.toDataURL(data.totpURI, { margin: 1, width: 220 }), secret, backupCodes: data.backupCodes });
  }

  async function confirm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const code = String(new FormData(e.currentTarget).get("code")).replace(/\s/g, "");
    const { error: err } = await authClient.twoFactor.verifyTotp({ code });
    setLoading(false);
    if (err) return setError(authError(err));
    router.push("/");
  }

  return (
    <Shell>
      <Title>Verificação em duas etapas</Title>
      <p className="mt-2 mb-6 text-muted">Obrigatória para administradores. Use um app como Google Authenticator, 1Password ou Authy.</p>
      {error ? <Alert>{error}</Alert> : null}
      {!setup ? (
        <form onSubmit={start} className="mt-4 flex flex-col gap-4">
          <Field label="Confirme sua senha" name="password" type="password" autoComplete="current-password" required data-testid="password" />
          <Button type="submit" disabled={loading} data-testid="start-2fa">
            Continuar
          </Button>
        </form>
      ) : (
        <div className="mt-4 flex flex-col gap-5">
          <div className="rounded-[14px] border border-line bg-surface p-6">
            <p className="text-sm text-cream">1. Escaneie o QR code no app autenticador.</p>
            {/* imagem gerada localmente (data URL); não passa pelo otimizador do Next */}
            <img src={setup.qr} alt="QR code para o app autenticador" className="my-4 h-[220px] w-[220px]" />
            <p className="text-xs text-muted">
              Ou digite a chave: <code data-testid="totp-secret" className="break-all text-cream">{setup.secret}</code>
            </p>
          </div>
          <div className="rounded-[14px] border border-line bg-surface p-6">
            <p className="text-sm text-cream">2. Guarde os códigos de recuperação em lugar seguro (cada um funciona uma vez):</p>
            <ul className="mt-3 grid grid-cols-2 gap-1 font-mono text-sm text-cream">
              {setup.backupCodes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
          <form onSubmit={confirm} className="flex flex-col gap-4">
            <Field label="3. Código de 6 dígitos do app" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} required data-testid="code" />
            <Button type="submit" disabled={loading} data-testid="confirm-2fa">
              Ativar
            </Button>
          </form>
        </div>
      )}
    </Shell>
  );
}
