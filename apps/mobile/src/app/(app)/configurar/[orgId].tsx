import {
  BR_STATES,
  formatBRL,
  type Publication,
  type UpdateOrganizationInput,
  type WeekRange,
} from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, Share, StyleSheet, View } from "react-native";
import { lookupCep } from "@/features/address";
import { BarberForm } from "@/features/BarberForm";
import { OrgLocation } from "@/features/OrgLocation";
import {
  useOrganization,
  usePublication,
  useSetPublication,
  useUpdateOrganization,
} from "@/features/organizations";
import { QrCode } from "@/features/QrCode";
import { useSetBusinessHours, useSchedule } from "@/features/schedule";
import { ServiceForm } from "@/features/ServiceForm";
import {
  durationLabel,
  useCreateService,
  useServices,
} from "@/features/services";
import { useCreateBarber, useTeam } from "@/features/team";
import {
  validateWeek,
  WeekEditor,
  type DraftRange,
} from "@/features/WeekEditor";
import { ApiError } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { shareUrl } from "@/lib/config";
import { cepToDisplay } from "@/lib/format";
import {
  Banner,
  Brand,
  Button,
  colors,
  fonts,
  Icon,
  LoadError,
  radius,
  Screen,
  SelectField,
  space,
  Text,
  TextField,
} from "@/ui";

/**
 * Assistente de configuração (onboarding do dono): logo depois de criar a barbearia, em tela
 * cheia, um passo por vez até a página ir ao ar. Cada passo grava na hora; dá para sair e
 * continuar depois (o cartão "Próximo passo" do início traz de volta ao passo pendente).
 */
const STEPS = [
  {
    key: "address",
    title: "Onde fica a barbearia",
    hint: "Para o cliente chegar e para aparecer em “Perto de você”.",
  },
  {
    key: "services",
    title: "O que você oferece",
    hint: "Serviços com preço e duração. Dá para mudar depois.",
  },
  {
    key: "barbers",
    title: "Quem atende",
    hint: "Você e sua equipe. Cada um faz os serviços que você marcar.",
  },
  {
    key: "business_hours",
    title: "Quando abre",
    hint: "Dias e horas de funcionamento. Os horários livres saem daqui.",
  },
  {
    key: "publish",
    title: "Colocar no ar",
    hint: "Publique a página e mande o link para seus clientes.",
  },
] as const;
const SUGGESTION: DraftRange[] = [1, 2, 3, 4, 5, 6].map((weekday) => ({
  weekday,
  start: "09:00",
  end: "19:00",
}));

function firstPending(p: Publication): number {
  const i = STEPS.findIndex((s) =>
    p.checks.some((c) => c.key === s.key && c.required && !c.ok),
  );
  return i === -1 ? STEPS.length - 1 : i;
}

export default function Setup() {
  const { orgId, passo } = useLocalSearchParams<{
    orgId: string;
    passo?: string;
  }>();
  const org = useOrganization(orgId);
  const pub = usePublication(orgId);
  const [step, setStep] = useState<number | null>(
    passo !== undefined
      ? Math.min(Math.max(Number(passo) || 0, 0), STEPS.length - 1)
      : null,
  );

  useEffect(() => {
    if (step === null && pub.data) setStep(firstPending(pub.data));
  }, [pub.data, step]);

  const exit = () => router.replace(`/barbearia/${orgId}` as never);
  const go = (n: number) => {
    void pub.refetch();
    setStep(n);
  };

  if (org.isError || pub.isError) {
    return (
      <Screen>
        <LoadError
          error={org.error ?? pub.error}
          fallback="Não foi possível abrir a configuração."
          onRetry={() => void Promise.all([org.refetch(), pub.refetch()])}
        />
      </Screen>
    );
  }
  if (step === null || !org.data) {
    return (
      <Screen>
        <Text>Carregando…</Text>
      </Screen>
    );
  }
  if (org.data.myRole !== "owner") {
    return (
      <Screen>
        <Banner tone="info">Só o proprietário configura a barbearia.</Banner>
        <Button label="Voltar" onPress={exit} />
      </Screen>
    );
  }

  const s = STEPS[step]!;
  const done = (k: string) =>
    pub.data?.checks.find((c) => c.key === k)?.ok ?? false;
  const nav = {
    next: () => go(step + 1),
    back: step > 0 ? () => go(step - 1) : undefined,
  };

  return (
    <Screen>
      <View style={styles.top}>
        <Brand />
        <Button
          variant="ghost"
          label="Continuar depois"
          onPress={exit}
          testID="setup-exit"
        />
      </View>

      <View style={{ gap: space.sm }}>
        <View
          style={styles.progress}
          role="progressbar"
          aria-valuenow={step + 1}
          aria-valuemin={1}
          aria-valuemax={STEPS.length}
        >
          {STEPS.map((x, i) => (
            <View
              key={x.key}
              style={[
                styles.bar,
                (i < step || done(x.key)) && styles.barDone,
                i === step && styles.barNow,
              ]}
            />
          ))}
        </View>
        <Text variant="label" testID="setup-step">
          Passo {step + 1} de {STEPS.length}
        </Text>
        <Text variant="display">{s.title}</Text>
        <Text>{s.hint}</Text>
      </View>

      {s.key === "address" ? <AddressStep orgId={orgId} {...nav} /> : null}
      {s.key === "services" ? <ServicesStep orgId={orgId} {...nav} /> : null}
      {s.key === "barbers" ? <BarbersStep orgId={orgId} {...nav} /> : null}
      {s.key === "business_hours" ? <HoursStep orgId={orgId} {...nav} /> : null}
      {s.key === "publish" ? (
        <PublishStep orgId={orgId} back={nav.back} goTo={go} onFinish={exit} />
      ) : null}
    </Screen>
  );
}

type Nav = { orgId: string; next: () => void; back?: () => void };

function Footer({
  back,
  primary,
  skip,
}: {
  back?: () => void;
  primary: {
    label: string;
    onPress: () => void;
    loading?: boolean;
    disabled?: boolean;
  };
  skip?: () => void;
}) {
  return (
    <View style={{ gap: space.sm, paddingTop: space.sm }}>
      <Button
        testID="setup-next"
        label={primary.label}
        onPress={primary.onPress}
        loading={primary.loading}
        disabled={primary.disabled}
      />
      <View
        style={{
          flexDirection: "row",
          gap: space.sm,
          justifyContent: "space-between",
        }}
      >
        {back ? (
          <Button
            variant="ghost"
            label="Voltar"
            onPress={back}
            testID="setup-back"
          />
        ) : (
          <View />
        )}
        {skip ? (
          <Button
            variant="ghost"
            label="Pular por agora"
            onPress={skip}
            testID="setup-skip"
          />
        ) : null}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- 1. endereço

function AddressStep({ orgId, next, back }: Nav) {
  const org = useOrganization(orgId);
  const update = useUpdateOrganization(orgId);
  const o = org.data!;
  const [f, setF] = useState({
    postalCode: cepToDisplay(o.postalCode),
    addressLine: o.addressLine ?? "",
    addressNumber: o.addressNumber ?? "",
    addressComplement: o.addressComplement ?? "",
    district: o.district ?? "",
    city: o.city ?? "",
    state: o.state,
  });
  const [cepHint, setCepHint] = useState<string | undefined>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f, v: string | null) => {
    setErrors((e) => ({ ...e, [k]: "", form: "" }));
    setF((x) => ({ ...x, [k]: v }));
  };

  async function onCep(text: string) {
    const masked = text
      .replace(/\D/g, "")
      .slice(0, 8)
      .replace(/^(\d{5})(\d)/, "$1-$2");
    set("postalCode", masked);
    const digits = masked.replace(/\D/g, "");
    if (digits.length !== 8) return setCepHint(undefined);
    setCepHint("Buscando endereço…");
    try {
      const a = await lookupCep(digits);
      setF((x) => ({
        ...x,
        addressLine: a.street || x.addressLine,
        district: a.district || x.district,
        city: a.city,
        state: a.state,
      }));
      setErrors((e) => ({ ...e, addressLine: "", city: "" }));
      setCepHint(
        a.street
          ? "Endereço preenchido. Confira e informe o número."
          : "CEP geral da cidade: informe rua e bairro.",
      );
    } catch (e) {
      setCepHint(
        e instanceof ApiError && e.code === "CEP_NOT_FOUND"
          ? "CEP não encontrado. Preencha o endereço."
          : "Não deu para buscar o CEP agora. Preencha o endereço.",
      );
    }
  }

  async function save() {
    const errs: Record<string, string> = {};
    if (!f.addressLine.trim()) errs.addressLine = "Informe a rua.";
    if (!f.city.trim()) errs.city = "Informe a cidade.";
    const cep = f.postalCode.replace(/\D/g, "");
    if (cep && cep.length !== 8) errs.postalCode = "CEP com 8 números.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const t = (v: string) => (v.trim() ? v.trim() : null);
    try {
      await update.mutateAsync({
        postalCode: cep || null,
        addressLine: f.addressLine.trim(),
        addressNumber: t(f.addressNumber),
        addressComplement: t(f.addressComplement),
        district: t(f.district),
        city: f.city.trim(),
        state: f.state as UpdateOrganizationInput["state"],
      });
      next();
    } catch (e) {
      setErrors({
        form: e instanceof Error ? e.message : "Não foi possível salvar.",
      });
    }
  }

  return (
    <>
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <TextField
              testID="w-cep"
              label="CEP"
              value={f.postalCode}
              onChangeText={(v) => void onCep(v)}
              keyboardType="number-pad"
              inputMode="numeric"
              placeholder="00000-000"
              maxLength={9}
              hint={cepHint ?? "Preenche o endereço sozinho."}
              error={errors.postalCode || undefined}
            />
          </View>
          <View style={{ width: 96 }}>
            <SelectField
              testID="w-state"
              label="UF"
              value={f.state}
              onChange={(v) => set("state", v)}
              options={BR_STATES.map((x) => ({ value: x, label: x }))}
            />
          </View>
        </View>
        <TextField
          testID="w-street"
          label="Rua"
          value={f.addressLine}
          onChangeText={(v) => set("addressLine", v)}
          error={errors.addressLine || undefined}
        />
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <TextField
              testID="w-number"
              label="Número"
              value={f.addressNumber}
              onChangeText={(v) => set("addressNumber", v)}
            />
          </View>
          <View style={{ flex: 2 }}>
            <TextField
              label="Complemento"
              value={f.addressComplement}
              onChangeText={(v) => set("addressComplement", v)}
            />
          </View>
        </View>
        <TextField
          testID="w-district"
          label="Bairro"
          value={f.district}
          onChangeText={(v) => set("district", v)}
        />
        <TextField
          testID="w-city"
          label="Cidade"
          value={f.city}
          onChangeText={(v) => set("city", v)}
          error={errors.city || undefined}
        />
      </View>
      <View style={styles.card}>
        <OrgLocation org={o} readOnly={false} />
      </View>
      {errors.form ? <Banner tone="error">{errors.form}</Banner> : null}
      <Footer
        back={back}
        primary={{
          label: "Salvar e continuar",
          onPress: () => void save(),
          loading: update.isPending,
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------- 2. serviços

function ServicesStep({ orgId, next, back }: Nav) {
  const services = useServices(orgId);
  const create = useCreateService(orgId);
  const active = (services.data ?? []).filter((s) => s.isActive);
  const [adding, setAdding] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const showForm = adding || (services.isSuccess && active.length === 0);

  return (
    <>
      {active.length ? (
        <View style={{ borderRadius: radius.lg, overflow: "hidden", gap: 1 }}>
          {active.map((s) => (
            <View key={s.id} style={styles.item} testID={`w-service-${s.name}`}>
              <Icon name="scissors" size={18} color={colors.accent} />
              <Text style={{ flex: 1, color: colors.text, fontWeight: "600" }}>
                {s.name}
              </Text>
              <Text variant="small">
                {durationLabel(s.durationMinutes)} · {formatBRL(s.priceCents)}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {showForm ? (
        <View style={styles.card}>
          <Text variant="label">
            {active.length ? "Outro serviço" : "Primeiro serviço"}
          </Text>
          <ServiceForm
            key={formKey}
            submitLabel="Adicionar serviço"
            submitting={create.isPending}
            onSubmit={async (v) => {
              await create.mutateAsync(v);
              setAdding(false);
              setFormKey((k) => k + 1);
            }}
          />
        </View>
      ) : (
        <Button
          variant="secondary"
          label="Adicionar outro serviço"
          onPress={() => setAdding(true)}
          testID="w-add-service"
        />
      )}
      <Footer
        back={back}
        primary={{
          label: "Continuar",
          onPress: next,
          disabled: active.length === 0,
        }}
        skip={active.length ? undefined : next}
      />
    </>
  );
}

// ---------------------------------------------------------------- 3. quem atende

function BarbersStep({ orgId, next, back }: Nav) {
  const team = useTeam(orgId);
  const schedule = useSchedule(orgId);
  const services = useServices(orgId);
  const create = useCreateBarber(orgId);
  const { data: session } = authClient.useSession();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const barbers = (team.data?.barbers ?? []).filter((b) => b.isActive);
  const meBarber = schedule.data?.barbers.some((b) => b.isMe) ?? false;
  const activeIds = (services.data ?? [])
    .filter((s) => s.isActive)
    .map((s) => s.id);

  async function iWork() {
    setError(null);
    try {
      await create.mutateAsync({
        displayName: session?.user.name ?? "Eu",
        serviceIds: activeIds,
        linkSelf: true,
      });
      void schedule.refetch();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível criar seu perfil.",
      );
    }
  }

  return (
    <>
      {!meBarber && schedule.isSuccess ? (
        <View style={styles.card}>
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 18,
              color: colors.text,
            }}
          >
            Você também corta?
          </Text>
          <Text variant="small">
            Você entra na agenda e aparece para os clientes, fazendo todos os
            serviços cadastrados.
          </Text>
          <Button
            testID="w-i-work"
            label="Sim, eu atendo"
            onPress={() => void iWork()}
            loading={create.isPending && !adding}
          />
        </View>
      ) : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
      {barbers.length ? (
        <View style={{ borderRadius: radius.lg, overflow: "hidden", gap: 1 }}>
          {barbers.map((b) => (
            <View
              key={b.id}
              style={styles.item}
              testID={`w-barber-${b.displayName}`}
            >
              <Icon name="user" size={18} color={colors.accent} />
              <Text style={{ flex: 1, color: colors.text, fontWeight: "600" }}>
                {b.displayName}
              </Text>
              <Text variant="small">
                {b.serviceIds.length}{" "}
                {b.serviceIds.length === 1 ? "serviço" : "serviços"}
                {b.acceptsOnlineBooking ? "" : " · sem agendamento online"}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {adding ? (
        <View style={styles.card}>
          <Text variant="label">Profissional da equipe</Text>
          <Text variant="small">
            Para quem não vai usar o app. Se quiser, convide depois em Equipe.
          </Text>
          <BarberForm
            orgId={orgId}
            submitLabel="Adicionar profissional"
            submitting={create.isPending}
            onSubmit={async (v) => {
              await create.mutateAsync({
                displayName: v.displayName,
                bio: v.bio,
                serviceIds: v.serviceIds,
              });
              setAdding(false);
            }}
          />
        </View>
      ) : (
        <Button
          variant="secondary"
          label="Adicionar outro profissional"
          onPress={() => setAdding(true)}
          testID="w-add-barber"
        />
      )}
      <Footer
        back={back}
        primary={{
          label: "Continuar",
          onPress: next,
          disabled: barbers.length === 0,
        }}
        skip={barbers.length ? undefined : next}
      />
    </>
  );
}

// ---------------------------------------------------------------- 4. funcionamento

function HoursStep({ orgId, next, back }: Nav) {
  const schedule = useSchedule(orgId);
  const save = useSetBusinessHours(orgId);
  const [draft, setDraft] = useState<DraftRange[] | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (schedule.data && draft === null)
      setDraft(
        schedule.data.businessHours.length
          ? schedule.data.businessHours
          : SUGGESTION,
      );
  }, [schedule.data, draft]);

  async function submit() {
    if (!draft) return;
    const errs = validateWeek(draft);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setError(null);
    try {
      await save.mutateAsync(draft as WeekRange[]);
      next();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  }

  if (!draft) return <Text>Carregando…</Text>;
  return (
    <>
      <Text variant="small">
        Sugestão: segunda a sábado, das 9h às 19h. Toque num dia para mudar ou
        fechar.
      </Text>
      <WeekEditor
        value={draft}
        onChange={setDraft}
        errors={errors}
        testID="w-day"
      />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Footer
        back={back}
        primary={{
          label: "Salvar e continuar",
          onPress: () => void submit(),
          loading: save.isPending,
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------- 5. publicar

const MISSING: Record<string, { label: string; step: number }> = {
  address: { label: "Endereço", step: 0 },
  services: { label: "Serviços", step: 1 },
  barbers: { label: "Quem atende", step: 2 },
  business_hours: { label: "Horário de funcionamento", step: 3 },
};

function PublishStep({
  orgId,
  back,
  goTo,
  onFinish,
}: {
  orgId: string;
  back?: () => void;
  goTo: (n: number) => void;
  onFinish: () => void;
}) {
  const org = useOrganization(orgId);
  const pub = usePublication(orgId);
  const set = useSetPublication(orgId);
  const [error, setError] = useState<string | null>(null);
  const p = pub.data;
  if (!p) return <Text>Carregando…</Text>;
  const missing = p.checks.filter((c) => c.required && !c.ok);
  const link = shareUrl(p.slug);

  async function publish() {
    setError(null);
    try {
      await set.mutateAsync(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível publicar.");
    }
  }
  async function share() {
    const text = `Agende seu horário na ${org.data?.name ?? "barbearia"}: ${link}`;
    if (Platform.OS !== "web") return void Share.share({ message: text });
    try {
      if (navigator.share)
        await navigator.share({ title: org.data?.name, text, url: link });
      else await navigator.clipboard.writeText(link);
    } catch {
      /* cancelado */
    }
  }

  if (p.isPublished) {
    return (
      <>
        <Banner tone="success" testID="w-published">
          Sua página está no ar. Agora é só divulgar.
        </Banner>
        <View style={[styles.card, { alignItems: "center" }]}>
          <QrCode value={link} size={200} testID="w-qr" />
          <Text
            selectable
            style={{
              color: colors.text,
              fontWeight: "600",
              textAlign: "center",
            }}
            testID="w-link"
          >
            {link}
          </Text>
          <Button
            label="Compartilhar link"
            onPress={() => void share()}
            testID="w-share"
          />
        </View>
        {!p.checks.find((c) => c.key === "location")?.ok ? (
          <Banner tone="info">
            Dica: marque a localização no mapa (passo 1) para aparecer para
            clientes por perto.
          </Banner>
        ) : null}
        <Button
          testID="setup-finish"
          label="Ir para a agenda"
          onPress={onFinish}
        />
      </>
    );
  }

  return (
    <>
      {missing.length ? (
        <View style={styles.card}>
          <Text variant="label">Falta pouco</Text>
          {missing.map((c) => (
            <Button
              key={c.key}
              variant="secondary"
              label={`Completar: ${MISSING[c.key]?.label ?? c.key}`}
              onPress={() => goTo(MISSING[c.key]?.step ?? 0)}
              testID={`w-missing-${c.key}`}
            />
          ))}
        </View>
      ) : (
        <View style={styles.card}>
          <Text
            style={{
              fontFamily: fonts.display,
              fontSize: 18,
              color: colors.text,
            }}
          >
            Tudo pronto
          </Text>
          <Text variant="small">
            Ao publicar, clientes podem ver seus serviços e marcar horário pelo
            link. Você pode tirar do ar quando quiser.
          </Text>
        </View>
      )}
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Footer
        back={back}
        primary={{
          label: "Publicar página",
          onPress: () => void publish(),
          loading: set.isPending,
          disabled: missing.length > 0,
        }}
        skip={onFinish}
      />
    </>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  progress: { flexDirection: "row", gap: 6 },
  bar: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.surfaceRaised,
  },
  barDone: { backgroundColor: colors.accent },
  barNow: { backgroundColor: colors.cream },
  card: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  row: { flexDirection: "row", gap: space.md },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    backgroundColor: colors.surface,
    minHeight: 56,
  },
});
