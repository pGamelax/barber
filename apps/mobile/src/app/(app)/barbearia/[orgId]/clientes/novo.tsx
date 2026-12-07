import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useCreateCustomer } from "@/features/customers";
import { goBack } from "@/features/session";
import { birthFromInput, maskBirth, phoneFromInput } from "@/lib/format";
import { Banner, Button, Screen, ScreenHeader, Stack, Text, TextField, useIsWide } from "@/ui";

/** Cadastrar cliente sem marcar horário (dono e gerente). */
export default function NewCustomer() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const create = useCreateCustomer(orgId);
  const wide = useIsWide();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [birth, setBirth] = useState("");
  const [errors, setErrors] = useState<{ name?: string; phone?: string; email?: string; birth?: string; form?: string }>({});

  async function submit() {
    const p = phoneFromInput(phone);
    const next: typeof errors = {};
    if (name.trim().length < 2) next.name = "Informe o nome.";
    if (p === undefined) next.phone = "Use DDD + número, ex.: 11 99999-0000.";
    const b = birthFromInput(birth);
    if (b === undefined) next.birth = "Use dia/mês (20/05) ou dia/mês/ano (20/05/1990).";
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      const c = await create.mutateAsync({ fullName: name.trim(), phone: p ?? null, email: email.trim(), internalNotes: notes, birthDate: b ?? null });
      // Computador: volta à lista com a ficha aberta ao lado. Celular: abre a ficha.
      if (wide) router.dismissTo(`/barbearia/${orgId}/clientes?id=${c.id}` as never);
      else router.replace(`/barbearia/${orgId}/clientes/${c.id}` as never);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Não foi possível cadastrar.";
      if (/telefone/i.test(msg)) setErrors({ phone: msg });
      else if (/e-mail/i.test(msg)) setErrors({ email: msg });
      else setErrors({ form: msg });
    }
  }

  return (
    <Screen>
      <ScreenHeader title="Novo cliente" onBack={() => goBack(`/barbearia/${orgId}/clientes`)} backLabel="Cancelar" />
      <Text variant="small">Para quem marca por telefone ou no balcão. Quem agenda pelo app entra na lista sozinho.</Text>
      <Stack>
        <TextField testID="nc-name" label="Nome" value={name} onChangeText={setName} error={errors.name} />
        <TextField testID="nc-phone" label="WhatsApp ou telefone (opcional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" inputMode="tel" placeholder="11 99999-0000" error={errors.phone} />
        <TextField testID="nc-email" label="E-mail (opcional)" value={email} onChangeText={setEmail} keyboardType="email-address" inputMode="email" autoCapitalize="none" error={errors.email} />
        <TextField testID="nc-birth" label="Aniversário (opcional)" value={birth} onChangeText={(t) => setBirth(maskBirth(t))} inputMode="numeric" keyboardType="number-pad" placeholder="20/05 ou 20/05/1990" error={errors.birth} hint="Para lembrar de parabenizar." />
        <TextField testID="nc-notes" label="Observações internas (opcional)" value={notes} onChangeText={setNotes} multiline numberOfLines={3} maxLength={1000} hint="Só a equipe vê." />
        {errors.form ? <Banner tone="error">{errors.form}</Banner> : null}
        <Button testID="nc-submit" label="Cadastrar cliente" onPress={() => void submit()} loading={create.isPending} />
      </Stack>
    </Screen>
  );
}
