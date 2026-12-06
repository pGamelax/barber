import { router } from "expo-router";
import { goBack } from "@/features/session";
import { useState } from "react";
import { slugSchema } from "@barber/shared";
import { ApiError } from "@/lib/api";
import { deviceTimezone, slugify, useCreateOrganization } from "@/features/organizations";
import { Banner, Brand, Button, Screen, Stack, Text, TextField } from "@/ui";

export default function NewOrganization() {
  const create = useCreateOrganization();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [phone, setPhone] = useState("");
  const [errors, setErrors] = useState<{ name?: string; slug?: string; phone?: string; form?: string }>({});

  const effectiveSlug = slugEdited ? slug : slugify(name);

  async function submit() {
    const next: typeof errors = {};
    if (name.trim().length < 2) next.name = "Informe o nome da barbearia.";
    const slugCheck = slugSchema.safeParse(effectiveSlug);
    if (!slugCheck.success) next.slug = slugCheck.error.issues[0]?.message ?? "Endereço inválido.";
    const digits = phone.replace(/\D/g, "");
    if (digits && (digits.length < 10 || digits.length > 11)) next.phone = "Use DDD + número, ex.: 11 99999-0000.";
    setErrors(next);
    if (Object.keys(next).length) return;

    try {
      const org = await create.mutateAsync({
        name: name.trim(),
        slug: slugCheck.data!,
        timezone: deviceTimezone(),
        ...(digits ? { phone: `+55${digits}` } : {}),
      });
      // Segue direto para o passo a passo da configuração.
      router.replace(`/configurar/${org.id}` as never);
    } catch (e) {
      if (e instanceof ApiError && e.code === "SLUG_TAKEN") setErrors({ slug: "Este endereço já está em uso. Escolha outro." });
      else setErrors({ form: e instanceof Error ? e.message : "Algo deu errado." });
    }
  }

  return (
    <Screen>
      <Brand />
      <Stack gap={8}>
        <Text variant="display">Sua barbearia</Text>
        <Text>Comece com 14 dias de teste grátis. Depois disso, em 5 passos rápidos, sua página fica pronta para receber agendamentos.</Text>
      </Stack>
      {errors.form ? <Banner tone="error">{errors.form}</Banner> : null}
      <Stack>
        <TextField testID="org-name" label="Nome da barbearia" value={name} onChangeText={setName} error={errors.name} />
        <TextField
          testID="org-slug"
          label="Endereço da página de agendamento"
          value={effectiveSlug}
          onChangeText={(v) => {
            setSlugEdited(true);
            setSlug(v.toLowerCase());
          }}
          autoCapitalize="none"
          hint={`O link dos seus clientes vai terminar em /s/${effectiveSlug || "sua-barbearia"}`}
          error={errors.slug}
        />
        <TextField
          testID="org-phone"
          label="WhatsApp ou telefone (opcional)"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          inputMode="tel"
          placeholder="11 99999-0000"
          error={errors.phone}
        />
        <Button testID="org-submit" label="Criar barbearia" onPress={submit} loading={create.isPending} />
        <Button variant="ghost" label="Cancelar" onPress={() => goBack()} />
      </Stack>
    </Screen>
  );
}
