import { createInvitationInput, INVITE_TTL_DAYS, type InviteRole } from "@barber/shared";
import { Link, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useCreateInvitation, useTeam } from "@/features/team";
import { Banner, Brand, Button, ChoiceChips, Screen, Section, space, Text, TextField } from "@/ui";

/** Convite por e-mail. Com ?barberId, liga a conta a um profissional já cadastrado sem app. */
export default function Invite() {
  const params = useLocalSearchParams<{ orgId: string; barberId?: string; name?: string }>();
  const { orgId } = params;
  const team = useTeam(orgId);
  const create = useCreateInvitation(orgId);
  const [name, setName] = useState(params.name ?? "");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteRole>("barber");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  const canManagers = team.data?.canManageManagers ?? false;
  const linked = params.barberId ? team.data?.barbers.find((b) => b.id === params.barberId) : undefined;

  async function submit() {
    const parsed = createInvitationInput.safeParse({ name, email, role, ...(params.barberId ? { barberId: params.barberId } : {}) });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0] ?? "form")] ??= i.message;
      setErrors(next);
      return;
    }
    setErrors({});
    try {
      await create.mutateAsync(parsed.data);
      router.replace({ pathname: "/barbearia/[orgId]/equipe", params: { orgId, enviado: parsed.data.email } });
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : "Não foi possível enviar o convite." });
    }
  }

  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Brand />
        <Link href={{ pathname: "/barbearia/[orgId]/equipe", params: { orgId } }} asChild>
          <Button variant="ghost" label="Cancelar" />
        </Link>
      </View>
      <Text variant="display">Convidar para a equipe</Text>
      <Text variant="small">
        A pessoa recebe um link por e-mail, válido por {INVITE_TTL_DAYS} dias e de uso único. Ela entra (ou cria a conta) com esse mesmo e-mail e aceita.
      </Text>
      <View style={{ gap: space.lg }}>
        <Section title="Quem">
          <TextField testID="i-name" label="Nome" value={name} onChangeText={setName} maxLength={80} error={errors.name} />
          <TextField
            testID="i-email"
            label="E-mail"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            inputMode="email"
            error={errors.email}
          />
          {linked ? (
            <Text variant="small">Ao aceitar, a conta assume o perfil de {linked.displayName}, com a agenda e os serviços dele.</Text>
          ) : (
            <ChoiceChips
              testID="i-role"
              label="Função"
              hint={
                role === "manager"
                  ? "Gerente cuida da agenda e dos serviços; cuida da equipe se você permitir em Dados e regras."
                  : "Barbeiro atende e vê a própria agenda."
              }
              value={role}
              options={[
                { value: "barber", label: "Barbeiro" },
                ...(canManagers ? [{ value: "manager" as const, label: "Gerente" }] : []),
              ]}
              onChange={setRole}
            />
          )}
        </Section>
        {errors.form ? <Banner tone="error" testID="i-error">{errors.form}</Banner> : null}
        <Button testID="i-submit" label="Enviar convite" onPress={submit} loading={create.isPending} />
      </View>
    </Screen>
  );
}
