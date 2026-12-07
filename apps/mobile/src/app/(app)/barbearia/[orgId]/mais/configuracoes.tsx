import { useLocalSearchParams } from "expo-router";
import { goBack } from "@/features/session";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  BR_STATES,
  BR_TIMEZONES,
  updateOrganizationInput,
  type OrganizationDetailsOutput,
  type UpdateOrganizationInput,
} from "@barber/shared";
import { ApiError } from "@/lib/api";
import { cepToDisplay, minutesLabel, phoneFromInput, phoneToDisplay } from "@/lib/format";
import { lookupCep } from "@/features/address";
import { OrgLocation } from "@/features/OrgLocation";
import { useOrganization, useUpdateOrganization } from "@/features/organizations";
import {
  Banner,
  Button,
  ChoiceChips,
  colors,
  Screen,
  ScreenHeader,
  Section,
  SelectField,
  space,
  Text,
  TextField,
  ToggleRow,
  useIsWide,
} from "@/ui";

type Form = {
  name: string;
  description: string;
  phone: string;
  email: string;
  slug: string;
  timezone: string;
  postalCode: string;
  addressLine: string;
  addressNumber: string;
  addressComplement: string;
  district: string;
  city: string;
  state: string | null;
  bookingSlotIntervalMinutes: number;
  minBookingNoticeMinutes: number;
  maxBookingDaysAhead: number;
  cancellationWindowMinutes: number;
  autoConfirmAppointments: boolean;
  noShowBlockThreshold: number;
  managersCanManageStaff: boolean;
  barbersCanManageOwnAvailability: boolean;
  barbersCanBlockTime: boolean;
};

function toForm(o: OrganizationDetailsOutput): Form {
  return {
    name: o.name,
    description: o.description ?? "",
    phone: phoneToDisplay(o.phone),
    email: o.email ?? "",
    slug: o.slug,
    timezone: o.timezone,
    postalCode: cepToDisplay(o.postalCode),
    addressLine: o.addressLine ?? "",
    addressNumber: o.addressNumber ?? "",
    addressComplement: o.addressComplement ?? "",
    district: o.district ?? "",
    city: o.city ?? "",
    state: o.state,
    ...o.bookingRules,
    ...o.permissions,
  };
}

/** Converte o formulário para o formato da API; telefone inválido vira erro de campo. */
function toPayload(f: Form): { payload: Record<string, unknown>; phoneError?: string } {
  const phone = phoneFromInput(f.phone);
  const { phone: _p, ...rest } = f;
  return {
    payload: { ...rest, phone: phone === undefined ? f.phone : phone },
    phoneError: phone === undefined ? "Use DDD + número, ex.: 11 99999-0000." : undefined,
  };
}

const INTERVALS = [10, 15, 20, 30, 45, 60].map((v) => ({ value: v, label: `${v} min` }));
const NOTICES = [0, 30, 60, 120, 240, 1440].map((v) => ({ value: v, label: v === 0 ? "Sem mínimo" : minutesLabel(v) }));
const DAYS_AHEAD = [7, 15, 30, 60, 90].map((v) => ({ value: v, label: `${v} dias` }));
const NO_SHOW = [0, 2, 3, 4, 5].map((v) => ({ value: v, label: v === 0 ? "Não bloquear" : `Com ${v} faltas` }));
const CANCEL = [0, 60, 120, 360, 720, 1440, 2880].map((v) => ({ value: v, label: v === 0 ? "Até a hora" : `${minutesLabel(v)} antes` }));

export default function OrganizationSettings() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const org = useOrganization(orgId);
  const update = useUpdateOrganization(orgId);
  const wide = useIsWide();
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Form | "form", string>>>({});
  const [saved, setSaved] = useState(false);
  const [cepStatus, setCepStatus] = useState<{ kind: "idle" | "loading" | "found" | "error"; message?: string }>({ kind: "idle" });
  const [lastCep, setLastCep] = useState<string | null>(null);

  useEffect(() => {
    if (org.data && !form) setForm(toForm(org.data));
  }, [org.data, form]);

  const original = useMemo(() => (org.data ? toPayload(toForm(org.data)).payload : null), [org.data]);
  const current = form ? toPayload(form) : null;
  const diff = useMemo(() => {
    if (!original || !current) return {};
    return Object.fromEntries(Object.entries(current.payload).filter(([k, v]) => original[k] !== v));
  }, [original, current]);
  const dirty = Object.keys(diff).length > 0;
  const readOnly = org.data?.myRole !== "owner";

  const timezones = useMemo(() => {
    const list: { value: string; label: string }[] = [...BR_TIMEZONES];
    if (form && !list.some((t) => t.value === form.timezone)) list.unshift({ value: form.timezone, label: form.timezone });
    return list;
  }, [form]);

  function set<K extends keyof Form>(key: K, value: Form[K]) {
    setSaved(false);
    setErrors((e) => ({ ...e, [key]: undefined, form: undefined }));
    setForm((f) => (f ? { ...f, [key]: value } : f));
  }

  /**
   * Preenche o endereço quando o CEP digitado chega a 8 dígitos. Só reage à digitação
   * (não ao CEP já salvo) e não repete a busca do mesmo CEP. Número e complemento ficam com a pessoa.
   */
  async function onCepChange(text: string) {
    set("postalCode", text);
    const digits = text.replace(/\D/g, "");
    if (digits.length !== 8 || digits === lastCep) {
      if (digits.length < 8) setCepStatus({ kind: "idle" });
      return;
    }
    setLastCep(digits);
    setCepStatus({ kind: "loading" });
    try {
      const a = await lookupCep(digits);
      setForm((f) =>
        f
          ? {
              ...f,
              addressLine: a.street || f.addressLine,
              district: a.district || f.district,
              city: a.city,
              state: a.state,
            }
          : f,
      );
      setErrors((e) => ({ ...e, postalCode: undefined, addressLine: undefined, city: undefined }));
      setCepStatus({ kind: "found", message: a.street ? "Endereço preenchido pelo CEP. Confira e informe o número." : "CEP geral da cidade: informe rua e bairro." });
    } catch (e) {
      const notFound = e instanceof ApiError && e.code === "CEP_NOT_FOUND";
      setCepStatus({ kind: "error", message: notFound ? "CEP não encontrado. Confira ou preencha o endereço manualmente." : "Não foi possível buscar o CEP agora. Preencha o endereço manualmente." });
    }
  }

  async function save() {
    if (!current) return;
    if (current.phoneError) return setErrors({ phone: current.phoneError });
    const parsed = updateOrganizationInput.safeParse(diff);
    if (!parsed.success) {
      const next: typeof errors = {};
      for (const issue of parsed.error.issues) next[(issue.path[0] as keyof Form) ?? "form"] = issue.message;
      return setErrors(next);
    }
    try {
      const updated = await update.mutateAsync(parsed.data as UpdateOrganizationInput);
      setForm(toForm(updated));
      setSaved(true);
    } catch (e) {
      if (e instanceof ApiError && e.code === "SLUG_TAKEN") setErrors({ slug: "Este endereço já está em uso." });
      else setErrors({ form: e instanceof Error ? e.message : "Não foi possível salvar." });
    }
  }

  if (org.isError) {
    return (
      <Screen>
        <Banner tone="error">Barbearia não encontrada ou sem acesso.</Banner>
      </Screen>
    );
  }
  if (!form || !org.data) {
    return (
      <Screen>
        <Text>Carregando…</Text>
      </Screen>
    );
  }

  const slugChanged = form.slug !== org.data.slug;

  const identity = (
    <Section title="Barbearia" description="Como os clientes veem sua barbearia." testID="sec-identity">
      <TextField testID="f-name" label="Nome" value={form.name} onChangeText={(v) => set("name", v)} editable={!readOnly} error={errors.name} />
      <TextField
        testID="f-description"
        label="Descrição (opcional)"
        value={form.description}
        onChangeText={(v) => set("description", v)}
        editable={!readOnly}
        multiline
        numberOfLines={3}
        maxLength={500}
        hint={`${form.description.length}/500`}
        error={errors.description}
      />
      <TextField testID="f-phone" label="WhatsApp ou telefone" value={form.phone} onChangeText={(v) => set("phone", v)} editable={!readOnly} keyboardType="phone-pad" inputMode="tel" placeholder="11 99999-0000" error={errors.phone} />
      <TextField testID="f-email" label="E-mail de contato" value={form.email} onChangeText={(v) => set("email", v)} editable={!readOnly} keyboardType="email-address" inputMode="email" autoCapitalize="none" error={errors.email} />
    </Section>
  );

  const address = (
    <Section title="Endereço" testID="sec-address">
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <TextField
            testID="f-cep"
            label="CEP"
            value={form.postalCode}
            onChangeText={onCepChange}
            editable={!readOnly}
            keyboardType="number-pad"
            inputMode="numeric"
            placeholder="00000-000"
            maxLength={9}
            error={errors.postalCode ?? (cepStatus.kind === "error" ? cepStatus.message : undefined)}
            hint={cepStatus.kind === "loading" ? "Buscando endereço…" : cepStatus.kind === "found" ? cepStatus.message : "Preenche o endereço automaticamente."}
          />
        </View>
        <View style={{ flex: 1 }}>
          <SelectField testID="f-state" label="UF" value={form.state} onChange={(v) => set("state", v)} disabled={readOnly} options={BR_STATES.map((s) => ({ value: s, label: s }))} />
        </View>
      </View>
      <TextField testID="f-street" label="Rua" value={form.addressLine} onChangeText={(v) => set("addressLine", v)} editable={!readOnly} error={errors.addressLine} />
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <TextField testID="f-number" label="Número" value={form.addressNumber} onChangeText={(v) => set("addressNumber", v)} editable={!readOnly} error={errors.addressNumber} />
        </View>
        <View style={{ flex: 2 }}>
          <TextField label="Complemento" value={form.addressComplement} onChangeText={(v) => set("addressComplement", v)} editable={!readOnly} />
        </View>
      </View>
      <TextField testID="f-district" label="Bairro" value={form.district} onChangeText={(v) => set("district", v)} editable={!readOnly} />
      <TextField testID="f-city" label="Cidade" value={form.city} onChangeText={(v) => set("city", v)} editable={!readOnly} />
      <SelectField testID="f-timezone" label="Fuso horário" value={form.timezone} onChange={(v) => set("timezone", v)} disabled={readOnly} options={timezones} />
      {org.data ? <OrgLocation org={org.data} readOnly={readOnly} /> : null}
    </Section>
  );

  const link = (
    <Section title="Link de agendamento" description="O endereço que você divulga no Instagram e no WhatsApp." testID="sec-link">
      <TextField
        testID="f-slug"
        label="Endereço"
        value={form.slug}
        onChangeText={(v) => set("slug", v.toLowerCase())}
        editable={!readOnly}
        autoCapitalize="none"
        hint={`…/barbearia/${form.slug}`}
        error={errors.slug}
      />
      {slugChanged ? <Banner tone="info">O link antigo deixa de funcionar. Atualize onde você já divulgou.</Banner> : null}
    </Section>
  );

  const rules = (
    <Section title="Regras de agendamento" description="Valem para os agendamentos feitos pelo link e pelo app." testID="sec-rules">
      <ChoiceChips testID="f-interval" label="Horários oferecidos a cada" value={form.bookingSlotIntervalMinutes} options={INTERVALS} onChange={(v) => set("bookingSlotIntervalMinutes", v)} disabled={readOnly} />
      <ChoiceChips testID="f-notice" label="Antecedência mínima para agendar" value={form.minBookingNoticeMinutes} options={NOTICES} onChange={(v) => set("minBookingNoticeMinutes", v)} disabled={readOnly} />
      <ChoiceChips testID="f-ahead" label="Agenda aberta para os próximos" value={form.maxBookingDaysAhead} options={DAYS_AHEAD} onChange={(v) => set("maxBookingDaysAhead", v)} disabled={readOnly} />
      <ChoiceChips testID="f-cancel" label="Cliente pode cancelar sozinho" value={form.cancellationWindowMinutes} options={CANCEL} onChange={(v) => set("cancellationWindowMinutes", v)} disabled={readOnly} />
      <ToggleRow
        testID="f-autoconfirm"
        label="Confirmar agendamentos automaticamente"
        hint="Desligado, cada agendamento fica pendente até alguém da equipe confirmar."
        value={form.autoConfirmAppointments}
        onChange={(v) => set("autoConfirmAppointments", v)}
        disabled={readOnly}
      />
      <ChoiceChips
        testID="f-noshow"
        label="Bloquear o agendamento online de quem falta"
        hint="Conta as faltas dos últimos 90 dias. A pessoa vê “fale direto com a barbearia”; a equipe continua agendando, e você pode liberar na ficha do cliente."
        value={form.noShowBlockThreshold}
        options={NO_SHOW}
        onChange={(v) => set("noShowBlockThreshold", v)}
        disabled={readOnly}
      />
    </Section>
  );

  const permissions = (
    <Section title="Permissões da equipe" description="O que gerentes e barbeiros podem fazer sem você." testID="sec-permissions">
      <ToggleRow label="Gerentes cuidam da equipe" hint="Convidar, editar e desativar barbeiros." value={form.managersCanManageStaff} onChange={(v) => set("managersCanManageStaff", v)} disabled={readOnly} testID="f-perm-staff" />
      <ToggleRow label="Barbeiros ajustam o próprio horário" hint="Jornada de trabalho e folgas." value={form.barbersCanManageOwnAvailability} onChange={(v) => set("barbersCanManageOwnAvailability", v)} disabled={readOnly} testID="f-perm-availability" />
      <ToggleRow label="Barbeiros bloqueiam horários" hint="Ex.: almoço, compromisso." value={form.barbersCanBlockTime} onChange={(v) => set("barbersCanBlockTime", v)} disabled={readOnly} testID="f-perm-block" />
    </Section>
  );

  return (
    <Screen width="wide">
      <ScreenHeader title="Dados e regras" eyebrow={org.data.name} onBack={() => goBack(`/barbearia/${orgId}/mais`)} backLabel="Voltar para Mais" />
      {readOnly ? <Banner tone="info">Só o proprietário altera estas informações.</Banner> : null}

      {wide ? (
        <View style={styles.columns}>
          <View style={styles.col}>
            {identity}
            {link}
            {permissions}
          </View>
          <View style={styles.col}>
            {address}
            {rules}
          </View>
        </View>
      ) : (
        <>
          {identity}
          {address}
          {link}
          {rules}
          {permissions}
        </>
      )}

      {!readOnly ? (
        <View style={[styles.saveBar, wide && { alignSelf: "flex-end", minWidth: 320 }]}>
          {saved && !dirty ? <Banner tone="success" testID="saved">Alterações salvas.</Banner> : null}
          {/* Avisos perto do botão: quem salva está no fim da página. */}
          {errors.form ? <Banner tone="error" testID="save-error">{errors.form}</Banner> : null}
          {Object.entries(errors).some(([k, v]) => k !== "form" && v) ? (
            <Banner tone="error" testID="fields-error">Corrija os campos destacados acima.</Banner>
          ) : null}
          <Button testID="save" label={dirty ? "Salvar alterações" : "Nada para salvar"} onPress={save} loading={update.isPending} disabled={!dirty} />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  row: { flexDirection: "row", gap: space.md },
  columns: { flexDirection: "row", gap: space.lg, alignItems: "flex-start" },
  col: { flex: 1, gap: space.lg },
  saveBar: { gap: space.sm, paddingTop: space.sm, borderTopWidth: 0, borderColor: colors.line },
});
