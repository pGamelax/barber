import { Link, router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import { roleLabel } from "@/features/organizations";
import { useAcceptInvitation, useInvitationPreview } from "@/features/team";
import { ApiError } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { savePendingInvite } from "@/lib/pending-invite";
import { Banner, Brand, Button, Card, Screen, Stack, Text } from "@/ui";

/**
 * Link do e-mail de convite (/convite?token=...). Abre com ou sem sessão: sem sessão, guarda o
 * token e pede para entrar ou criar a conta; depois do login, o início retoma o convite.
 */
export default function AcceptInvite() {
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { data: session } = authClient.useSession();
  const signedIn = !!session;
  const preview = useInvitationPreview(token, signedIn);
  const accept = useAcceptInvitation();

  useEffect(() => {
    if (token && !signedIn) void savePendingInvite(token);
  }, [token, signedIn]);

  const p = preview.data;
  const wrongEmail = p && session && p.email.toLowerCase() !== session.user.email.toLowerCase();
  const unverified = p && session && !wrongEmail && !session.user.emailVerified;

  async function onAccept() {
    if (!token) return;
    const res = await accept.mutateAsync(token).catch(() => null);
    if (res) router.replace({ pathname: "/barbearia/[orgId]", params: { orgId: res.organizationId } });
  }

  return (
    <Screen>
      <Brand />
      <Text variant="display">Convite para a equipe</Text>

      {!token ? <Banner tone="error">Link de convite incompleto. Abra de novo o link do e-mail.</Banner> : null}

      {token && !signedIn ? (
        <Stack>
          <Text>Para aceitar, entre ou crie sua conta usando o mesmo e-mail que recebeu o convite. Depois disso, o convite abre de novo aqui.</Text>
          <Link href="/entrar" asChild>
            <Button testID="invite-signin" label="Entrar" />
          </Link>
          <Link href="/criar-conta" asChild>
            <Button testID="invite-signup" variant="secondary" label="Criar conta" />
          </Link>
        </Stack>
      ) : null}

      {signedIn && preview.isPending && token ? <Text>Carregando convite…</Text> : null}
      {preview.error ? (
        <Banner tone="error" testID="invite-error">
          {preview.error instanceof ApiError && preview.error.status === 404 ? "Convite não encontrado. Confira o link ou peça um novo." : preview.error.message}
        </Banner>
      ) : null}

      {p ? (
        <Card testID="invite-card">
          <Text variant="eyebrow">{roleLabel[p.role]}</Text>
          <Text variant="title" testID="invite-org">{p.organizationName}</Text>
          <Text variant="small">
            {p.inviterName} convidou {p.email}
            {p.status === "pending" ? ` · vale até ${new Date(p.expiresAt).toLocaleDateString("pt-BR")}` : ""}
          </Text>
        </Card>
      ) : null}

      {p && p.status === "expired" ? <Banner tone="error">Este convite expirou. Peça um novo a quem convidou.</Banner> : null}
      {p && (p.status === "accepted" || p.status === "revoked") ? <Banner tone="error">Este convite já foi usado ou cancelado.</Banner> : null}
      {p && p.status === "pending" && wrongEmail ? (
        <Banner tone="error" testID="invite-wrong-email">
          Você entrou como {session!.user.email}, mas o convite é para {p.email}. Saia e entre com a conta certa.
        </Banner>
      ) : null}
      {p && p.status === "pending" && unverified ? (
        <Banner tone="info">Confirme seu e-mail pelo link que enviamos e depois volte a este convite.</Banner>
      ) : null}
      {accept.error ? <Banner tone="error" testID="invite-accept-error">{accept.error.message}</Banner> : null}

      {p && p.status === "pending" && !wrongEmail && !unverified ? (
        <Button testID="invite-accept" label="Aceitar e entrar na equipe" onPress={onAccept} loading={accept.isPending} />
      ) : null}

      {signedIn ? (
        <View>
          <Link href="/" asChild>
            <Button variant="ghost" label="Ir para o início" />
          </Link>
        </View>
      ) : null}
    </Screen>
  );
}
