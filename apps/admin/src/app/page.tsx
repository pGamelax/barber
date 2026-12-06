"use client";
import type { OrganizationOutput } from "@barber/shared";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { Alert, Button, Shell, Title } from "./ui";

type State =
  | { kind: "loading" }
  | { kind: "ok"; orgs: OrganizationOutput[] }
  | { kind: "denied"; message: string };

const dateFmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });

/** Lista de barbearias (somente leitura, Fase 1.7). A API decide quem pode ver. */
export default function Organizations() {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const session = await authClient.getSession();
      if (!session.data) return router.replace("/entrar/");
      try {
        const { organizations } = await adminApi.organizations();
        if (!cancelled) setState({ kind: "ok", orgs: organizations });
      } catch (e) {
        if (!(e instanceof ApiError)) return setState({ kind: "denied", message: "Sem conexão com a API." });
        if (e.code === "TWO_FACTOR_REQUIRED") return router.replace("/ativar-2fa/");
        if (e.code === "RECENT_LOGIN_REQUIRED" || e.code === "UNAUTHENTICATED") {
          await authClient.signOut();
          return router.replace("/entrar/");
        }
        if (e.status === 404) return setState({ kind: "denied", message: "Esta conta não tem acesso à administração." });
        setState({ kind: "denied", message: e.message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function signOut() {
    await authClient.signOut();
    router.replace("/entrar/");
  }

  return (
    <Shell wide>
      <div className="flex items-end justify-between gap-4">
        <Title>Barbearias</Title>
        <Button variant="secondary" onClick={signOut} data-testid="signout">
          Sair
        </Button>
      </div>
      <div className="mt-6">
        {state.kind === "loading" ? <p className="text-muted">Carregando…</p> : null}
        {state.kind === "denied" ? <Alert>{state.message}</Alert> : null}
        {state.kind === "ok" ? (
          state.orgs.length === 0 ? (
            <p className="text-muted">Nenhuma barbearia cadastrada ainda.</p>
          ) : (
            <div className="overflow-x-auto rounded-[14px] border border-line bg-surface">
              <table className="w-full text-left text-sm" data-testid="orgs">
                <thead className="border-b border-line text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Nome</th>
                    <th className="px-5 py-3 font-semibold">Endereço</th>
                    <th className="px-5 py-3 font-semibold">Situação</th>
                    <th className="px-5 py-3 font-semibold">Página</th>
                    <th className="px-5 py-3 font-semibold">Cadastro</th>
                  </tr>
                </thead>
                <tbody>
                  {state.orgs.map((o) => (
                    <tr key={o.id} className="border-b border-line last:border-0">
                      <td className="px-5 py-3 font-medium text-cream">{o.name}</td>
                      <td className="px-5 py-3 text-muted">/{o.slug}</td>
                      <td className="px-5 py-3">{o.status === "active" ? "Ativa" : "Suspensa"}</td>
                      <td className="px-5 py-3">{o.isPublished ? "Publicada" : "Rascunho"}</td>
                      <td className="px-5 py-3 text-muted">{dateFmt.format(new Date(o.createdAt))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}
      </div>
    </Shell>
  );
}
