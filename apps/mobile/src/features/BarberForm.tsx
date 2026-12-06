import { useState } from "react";
import { View } from "react-native";
import type { TeamBarber } from "@barber/shared";
import { useServices } from "@/features/services";
import { Banner, Button, MultiChips, Section, space, Text, TextField, ToggleRow } from "@/ui";

export interface BarberFormValue {
  displayName: string;
  bio: string | null;
  serviceIds: string[];
  isActive: boolean;
  acceptsOnlineBooking: boolean;
}

/** Formulário de profissional (criar e editar): nome, apresentação e serviços que faz. */
export function BarberForm({
  orgId,
  initial,
  defaultName = "",
  showStatus,
  submitLabel,
  submitting,
  onSubmit,
}: {
  orgId: string;
  initial?: TeamBarber;
  defaultName?: string;
  showStatus?: boolean;
  submitLabel: string;
  submitting: boolean;
  onSubmit: (v: BarberFormValue) => Promise<void>;
}) {
  const services = useServices(orgId);
  const [displayName, setDisplayName] = useState(initial?.displayName ?? defaultName);
  const [bio, setBio] = useState(initial?.bio ?? "");
  const [serviceIds, setServiceIds] = useState<string[]>(initial?.serviceIds ?? []);
  const [isActive, setIsActive] = useState(initial?.isActive ?? true);
  const [online, setOnline] = useState(initial?.acceptsOnlineBooking ?? true);
  const [errors, setErrors] = useState<{ name?: string; form?: string }>({});

  const active = (services.data ?? []).filter((s) => s.isActive || serviceIds.includes(s.id));

  async function submit() {
    if (displayName.trim().length < 2) {
      setErrors({ name: "Informe o nome que os clientes vão ver." });
      return;
    }
    setErrors({});
    try {
      await onSubmit({ displayName: displayName.trim(), bio: bio.trim() || null, serviceIds, isActive, acceptsOnlineBooking: online });
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : "Não foi possível salvar." });
    }
  }

  return (
    <View style={{ gap: space.lg }}>
      <Section title="Profissional">
        <TextField testID="b-name" label="Nome de exibição" value={displayName} onChangeText={setDisplayName} maxLength={80} error={errors.name} hint="É o nome que o cliente vê ao escolher o profissional." />
        <TextField testID="b-bio" label="Apresentação (opcional)" value={bio} onChangeText={setBio} multiline numberOfLines={2} maxLength={300} />
      </Section>
      <Section title="Serviços que faz" description="Só estes aparecem para o cliente quando ele escolher este profissional.">
        {services.isPending ? <Text>Carregando serviços…</Text> : null}
        {services.data && active.length === 0 ? <Text variant="small">Cadastre os serviços da barbearia primeiro.</Text> : null}
        {active.length ? (
          <MultiChips
            testID="b-services"
            label="Serviços"
            options={active.map((s) => ({ value: s.id, label: s.name }))}
            value={serviceIds}
            onChange={setServiceIds}
          />
        ) : null}
      </Section>
      {showStatus ? (
        <Section title="Agenda">
          <ToggleRow testID="b-online" label="Aceita agendamento pelo app" hint="Desligado, só a equipe marca horários para ele." value={online} onChange={setOnline} />
          <ToggleRow testID="b-active" label="Ativo" hint="Desativado, some da agenda e da página de agendamento." value={isActive} onChange={setIsActive} />
        </Section>
      ) : null}
      {errors.form ? <Banner tone="error" testID="b-error">{errors.form}</Banner> : null}
      <Button testID="b-submit" label={submitLabel} onPress={submit} loading={submitting} />
    </View>
  );
}
