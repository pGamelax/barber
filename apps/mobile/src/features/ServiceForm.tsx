import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { createServiceInput, formatBRL, parseBRL, updateServiceInput, type ServiceOutput } from "@barber/shared";
import { ApiError } from "@/lib/api";
import { Banner, Button, ChoiceChips, Section, space, TextField, ToggleRow } from "@/ui";

const DURATIONS = [15, 20, 30, 40, 45, 60, 90, 120];
const BUFFERS = [0, 5, 10, 15, 20, 30].map((v) => ({ value: v, label: v === 0 ? "Nenhum" : `${v} min` }));

export interface ServiceFormValue {
  name: string;
  description: string | null;
  durationMinutes: number;
  bufferAfterMinutes: number;
  priceCents: number;
  isActive?: boolean;
}

/**
 * Formulário de serviço (criar e editar). Preço digitado em reais e enviado em centavos;
 * validação local com os mesmos schemas da API.
 */
export function ServiceForm({
  initial,
  onSubmit,
  submitting,
  submitLabel,
  showActive,
}: {
  initial?: ServiceOutput;
  onSubmit: (value: ServiceFormValue) => Promise<void>;
  submitting: boolean;
  submitLabel: string;
  showActive?: boolean;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [duration, setDuration] = useState(String(initial?.durationMinutes ?? 30));
  const [price, setPrice] = useState(initial ? formatBRL(initial.priceCents).replace("R$ ", "") : "");
  const [buffer, setBuffer] = useState(initial?.bufferAfterMinutes ?? 0);
  const [isActive, setIsActive] = useState(initial?.isActive ?? true);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  async function submit() {
    const priceCents = parseBRL(price);
    const value = {
      name,
      description,
      durationMinutes: Number(duration.replace(/\D/g, "")) || 0,
      bufferAfterMinutes: buffer,
      priceCents: priceCents ?? -1,
      ...(showActive ? { isActive } : {}),
    };
    const parsed = (showActive ? updateServiceInput : createServiceInput).safeParse(value);
    const next: Record<string, string> = {};
    if (priceCents === null) next.priceCents = "Informe o preço, ex.: 45,00";
    if (!parsed.success) for (const i of parsed.error.issues) next[String(i.path[0] ?? "form")] ??= i.message;
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      await onSubmit({ ...value, description: description.trim() || null });
    } catch (e) {
      if (e instanceof ApiError && e.code === "SERVICE_NAME_TAKEN") setErrors({ name: "Já existe um serviço ativo com esse nome." });
      else setErrors({ form: e instanceof Error ? e.message : "Não foi possível salvar." });
    }
  }

  return (
    <View style={{ gap: space.lg }}>
      <Section title="Serviço">
        <TextField testID="s-name" label="Nome" value={name} onChangeText={setName} placeholder="Ex.: Corte masculino" error={errors.name} />
        <TextField
          testID="s-description"
          label="Descrição (opcional)"
          value={description}
          onChangeText={setDescription}
          multiline
          numberOfLines={2}
          maxLength={300}
          error={errors.description}
        />
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <TextField
              testID="s-price"
              label="Preço (R$)"
              value={price}
              onChangeText={setPrice}
              keyboardType="decimal-pad"
              inputMode="decimal"
              placeholder="45,00"
              error={errors.priceCents}
            />
          </View>
          <View style={{ flex: 1 }}>
            <TextField
              testID="s-duration"
              label="Duração (min)"
              value={duration}
              onChangeText={setDuration}
              keyboardType="number-pad"
              inputMode="numeric"
              error={errors.durationMinutes}
              hint="Múltiplos de 5"
            />
          </View>
        </View>
        <ChoiceChips
          testID="s-duration-pick"
          label="Durações comuns"
          value={Number(duration) || 0}
          options={DURATIONS.map((d) => ({ value: d, label: d < 60 ? `${d} min` : d % 60 ? `${Math.floor(d / 60)} h ${d % 60}` : `${d / 60} h` }))}
          onChange={(v) => setDuration(String(v))}
        />
        <ChoiceChips
          testID="s-buffer"
          label="Intervalo depois do atendimento"
          hint="Tempo para limpar e preparar a cadeira. A agenda fica bloqueada nesse período."
          value={buffer}
          options={BUFFERS}
          onChange={setBuffer}
        />
        {showActive ? (
          <ToggleRow
            testID="s-active"
            label="Serviço ativo"
            hint="Desativado, deixa de aparecer para agendamento. O histórico continua."
            value={isActive}
            onChange={setIsActive}
          />
        ) : null}
      </Section>
      {errors.form ? <Banner tone="error">{errors.form}</Banner> : null}
      {Object.entries(errors).some(([k, v]) => k !== "form" && v) ? <Banner tone="error">Corrija os campos destacados.</Banner> : null}
      <Button testID="s-submit" label={submitLabel} onPress={submit} loading={submitting} />
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", gap: space.md } });
