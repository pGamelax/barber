import { router, useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useOrganization } from "@/features/organizations";
import { billingTag, useBilling } from "@/features/billing";
import { formatBRL } from "@barber/shared";
import { todayIn, useAgenda } from "@/features/agenda";
import { useSchedule } from "@/features/schedule";
import { useServices } from "@/features/services";
import { useTeam } from "@/features/team";
import {
  Banner,
  colors,
  fonts,
  Icon,
  IconButton,
  initials,
  radius,
  Screen,
  space,
  Tag,
  Text,
  useIsWide,
} from "@/ui";

type Step = {
  key: string;
  title: string;
  hint: string;
  done: boolean;
  soon?: boolean;
  go?: () => void;
};

/**
 * Início da barbearia. Enquanto a agenda não existe (Fase 3), mostra o que falta para a
 * barbearia ficar pronta e números reais do cadastro — nada de dados de exemplo.
 */
export default function Today() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const org = useOrganization(orgId);
  const services = useServices(orgId);
  const staff = org.data ? org.data.myRole !== "barber" : false;
  const team = useTeam(staff ? orgId : undefined);
  const schedule = useSchedule(staff ? orgId : undefined);
  const agenda = useAgenda(
    orgId,
    org.data ? todayIn(org.data.timezone) : undefined,
  );
  const wide = useIsWide();

  const o = org.data;
  const activeServices = (services.data ?? []).filter((s) => s.isActive).length;
  const activeBarbers = (team.data?.barbers ?? []).filter(
    (b) => b.isActive,
  ).length;
  // "Hoje, 6 de dez" no fuso da barbearia (sem o ponto da abreviação).
  const today = `Hoje, ${new Date().toLocaleDateString("pt-BR", { day: "numeric", month: "short", timeZone: o?.timezone }).replace(/\.$/, "")}`;
  const path = (p: string) => router.push(`/barbearia/${orgId}${p}` as never);
  const billing = useBilling(orgId);
  const bill = billing.data;
  const tag = bill ? billingTag(bill) : null;
  // O dono configura pelo assistente (um passo por vez); gerentes vão direto à tela.
  const owner = o?.myRole === "owner";
  const setup = (n: number, screen: string) => () =>
    owner
      ? router.push(`/configurar/${orgId}?passo=${n}` as never)
      : path(screen);

  const steps: Step[] = [
    {
      key: "dados",
      title: "Endereço",
      hint: "Onde fica a barbearia.",
      done: !!(o?.addressLine && o?.city),
      go: setup(0, "/mais/configuracoes"),
    },
    {
      key: "servicos",
      title: "Serviços",
      hint: "O que você oferece, com preço e duração.",
      done: activeServices > 0,
      go: setup(1, "/mais/servicos"),
    },
    {
      key: "equipe",
      title: "Profissionais",
      hint: "Quem atende e quais serviços faz.",
      done: activeBarbers > 0,
      go: setup(2, "/equipe"),
    },
    {
      key: "horarios",
      title: "Horários de atendimento",
      hint: "Dias e horas em que a barbearia atende.",
      done: (schedule.data?.businessHours.length ?? 0) > 0,
      go: setup(3, "/mais/horarios"),
    },
    {
      key: "publicar",
      title: "Publicar a página",
      hint: "O link para seus clientes marcarem.",
      done: !!o?.isPublished,
      go: setup(4, "/mais/pagina"),
    },
  ];
  const next = steps.find((s) => !s.done && !s.soon);
  const doneCount = steps.filter((s) => s.done).length;

  // Dia de hoje a partir da agenda real.
  const now = Date.now();
  const todays = (agenda.data?.barbers ?? []).flatMap((b) =>
    b.appointments.map((a) => ({ a, barber: b.displayName })),
  );
  const live = todays.filter(
    ({ a }) =>
      a.status === "confirmed" ||
      a.status === "pending" ||
      a.status === "completed",
  );
  const upcoming = live
    .filter(({ a }) => a.status !== "completed" && Date.parse(a.endsAt) > now)
    .sort((x, y) => x.a.startsAt.localeCompare(y.a.startsAt))[0];
  const expected = live.reduce((n, { a }) => n + a.totalPriceCents, 0);
  const minutesTo = upcoming
    ? Math.round((Date.parse(upcoming.a.startsAt) - now) / 60_000)
    : 0;
  const whenLabel = !upcoming
    ? ""
    : minutesTo <= 0
      ? "agora"
      : minutesTo < 60
        ? `em ${minutesTo} min`
        : `às ${upcoming.a.startTime}`;

  return (
    <Screen width="wide">
      <View style={styles.top}>
        {!wide ? (
          <Pressable
            testID="org-switcher"
            role="button"
            aria-label={`Trocar de barbearia (atual: ${o?.name ?? ""})`}
            onPress={() => router.push("/barbearias")}
            style={({ pressed }) => [
              styles.switcher,
              pressed && { backgroundColor: colors.surfaceRaised },
            ]}
          >
            <View style={styles.orgMark}>
              <Text
                style={{
                  fontFamily: fonts.display,
                  fontSize: 12,
                  color: colors.bg,
                }}
              >
                {initials((o?.name ?? "").replace(/^barbearia\s+/i, ""))}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              style={{
                fontWeight: "600",
                fontSize: 14,
                color: colors.text,
                flexShrink: 1,
              }}
              testID="org-title"
            >
              {o?.name ?? ""}
            </Text>
            <Icon name="down" size={14} color={colors.muted} />
          </Pressable>
        ) : (
          <Text variant="small" testID="org-title">
            {o?.name ?? ""}
          </Text>
        )}
        <IconButton
          icon="user"
          label="Minha conta"
          onPress={() => router.push("/conta")}
          testID="go-account"
        />
      </View>

      {org.isError ? (
        <Banner tone="error">Barbearia não encontrada ou sem acesso.</Banner>
      ) : null}
      {bill && staff && (bill.access === "blocked" || bill.status === "past_due" || (bill.status === "trialing" && (bill.daysLeft ?? 99) <= 3 && !bill.subscribed)) ? (
        <Pressable testID="billing-alert" role="link" onPress={() => path("/mais/assinatura")}>
          <Banner tone={bill.access === "blocked" || bill.status === "past_due" ? "error" : "info"}>
            {bill.access === "blocked"
              ? "Assinatura vencida: sua página está fora do ar e o painel ficou só para consulta. Toque para regularizar."
              : bill.status === "past_due"
                ? "Pagamento atrasado. Toque para pagar e manter sua página no ar."
                : `Seu teste grátis termina em ${bill.daysLeft === 1 ? "1 dia" : `${bill.daysLeft} dias`}. Toque para assinar.`}
          </Banner>
        </Pressable>
      ) : null}

      <View style={{ gap: 6 }}>
        <Text variant="display" testID="today">
          {today}
        </Text>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          {tag ? <Tag tone={tag.tone}>{tag.text}</Tag> : null}
          {o && !o.isPublished ? <Tag>Página não publicada</Tag> : null}
        </View>
      </View>

      <View
        style={[
          styles.columns,
          wide && { flexDirection: "row", alignItems: "flex-start" },
        ]}
      >
        <View style={{ flex: wide ? 3 : undefined, gap: space.lg }}>
          {upcoming ? (
            <Pressable
              testID="next-appointment"
              role="button"
              aria-label={`Próximo atendimento: ${upcoming.a.customer.name} às ${upcoming.a.startTime}`}
              onPress={() =>
                path(`/agenda/${upcoming.a.id}?data=${agenda.data?.date}`)
              }
              style={({ pressed }) => [
                styles.hero,
                pressed && { opacity: 0.9 },
              ]}
            >
              <View style={styles.heroTop}>
                <Text style={styles.heroEyebrow}>Próximo · {whenLabel}</Text>
                <Text
                  style={{
                    fontFamily: fonts.display,
                    fontSize: 22,
                    color: colors.bg,
                  }}
                >
                  {upcoming.a.startTime}
                </Text>
              </View>
              <View style={{ gap: 4 }}>
                <Text style={styles.heroTitle}>{upcoming.a.customer.name}</Text>
                <Text style={styles.heroText}>
                  {upcoming.a.services.map((x) => x.name).join(" + ")} · com{" "}
                  {upcoming.barber}
                </Text>
              </View>
            </Pressable>
          ) : staff && next ? (
            <View style={styles.hero} testID="setup-card">
              <View style={styles.heroTop}>
                <Text style={styles.heroEyebrow}>
                  {next ? "Próximo passo" : "Configuração"}
                </Text>
                <Text
                  style={{
                    fontFamily: fonts.display,
                    fontSize: 18,
                    color: colors.bg,
                  }}
                >
                  {doneCount}/{steps.length}
                </Text>
              </View>
              <View style={{ gap: 4 }}>
                <Text style={styles.heroTitle}>
                  {next ? next.title : "Tudo pronto por enquanto"}
                </Text>
                <Text style={styles.heroText}>
                  {next ? next.hint : "Sua página está no ar."}
                </Text>
              </View>
              {next?.go ? (
                <Pressable
                  testID={`setup-next-${next.key}`}
                  role="button"
                  onPress={next.go}
                  style={({ pressed }) => [
                    styles.heroButton,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text
                    style={{
                      color: colors.cream,
                      fontWeight: "700",
                      fontSize: 15,
                    }}
                  >
                    Continuar
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <View style={styles.hero} testID="setup-card">
              <Text style={styles.heroEyebrow}>Hoje</Text>
              <Text style={styles.heroTitle}>
                {live.length
                  ? "Atendimentos do dia encerrados"
                  : "Nenhum atendimento por enquanto"}
              </Text>
              <Text style={styles.heroText}>
                {staff
                  ? "Agende pela aba Agenda: escolha o serviço, o profissional e o horário livre."
                  : "Os horários marcados com você aparecem aqui."}
              </Text>
              {staff ? (
                <Pressable
                  testID="today-schedule"
                  role="button"
                  onPress={() => path("/agenda")}
                  style={({ pressed }) => [
                    styles.heroButton,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Text
                    style={{
                      color: colors.cream,
                      fontWeight: "700",
                      fontSize: 15,
                    }}
                  >
                    Abrir agenda
                  </Text>
                </Pressable>
              ) : null}
            </View>
          )}

          <View style={styles.tiles}>
            <Pressable
              role="button"
              aria-label="Atendimentos hoje"
              onPress={() => path("/agenda")}
              style={styles.tile}
            >
              <Text variant="small">Atendimentos hoje</Text>
              <Text style={styles.tileNumber} testID="count-today">
                {agenda.data ? live.length : "–"}
              </Text>
            </Pressable>
            <Pressable
              role="button"
              aria-label="Previsto hoje"
              onPress={() => path("/agenda")}
              style={styles.tile}
            >
              <Text variant="small">Previsto hoje</Text>
              <Text
                style={styles.tileNumber}
                testID="expected-today"
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {agenda.data
                  ? formatBRL(expected)
                      .replace(",00", "")
                      .replace(" ", "\u00A0")
                  : "–"}
              </Text>
            </Pressable>
          </View>
        </View>

        {staff && steps.some((x) => !x.done && !x.soon) ? (
          <View
            style={[styles.checklist, wide && { flex: 2 }]}
            testID="setup-steps"
          >
            <Text
              variant="title"
              style={{
                fontSize: 18,
                paddingHorizontal: space.lg,
                paddingBottom: space.xs,
              }}
            >
              Deixe a barbearia pronta
            </Text>
            {steps.map((s) => (
              <Pressable
                key={s.key}
                testID={`step-${s.key}`}
                role={s.go ? "button" : undefined}
                aria-label={`${s.title}${s.done ? ", feito" : s.soon ? ", em breve" : ""}`}
                disabled={!s.go}
                onPress={s.go}
                style={({ pressed }) => [
                  styles.step,
                  pressed && { backgroundColor: colors.surfaceRaised },
                ]}
              >
                <View
                  style={[
                    styles.check,
                    s.done && styles.checkDone,
                    s.soon && styles.checkSoon,
                  ]}
                >
                  {s.done ? (
                    <Icon
                      name="check"
                      size={16}
                      color={colors.onAccent}
                      strokeWidth={3}
                    />
                  ) : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontWeight: "600",
                      fontSize: 15,
                      color: s.soon ? colors.muted : colors.text,
                    }}
                  >
                    {s.title}
                  </Text>
                  <Text variant="small">{s.soon ? "Em breve" : s.hint}</Text>
                </View>
                {s.go ? (
                  <Icon name="chevron" size={18} color={colors.muted} />
                ) : null}
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: space.md,
  },
  switcher: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: 44,
    paddingLeft: 6,
    paddingRight: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    flexShrink: 1,
  },
  orgMark: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.cream,
    alignItems: "center",
    justifyContent: "center",
  },
  columns: { gap: space.lg },
  hero: {
    backgroundColor: colors.cream,
    borderRadius: radius.xl,
    padding: space.xl - 4,
    gap: space.md,
  },
  heroTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  heroEyebrow: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
    color: "#4A463F",
  },
  heroTitle: {
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 30,
    color: colors.bg,
  },
  heroText: { fontSize: 15, lineHeight: 21, color: "#4A463F" },
  heroButton: {
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  tiles: { flexDirection: "row", gap: space.md - 2 },
  tile: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: 4,
  },
  tileNumber: {
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 36,
    color: colors.text,
  },
  checklist: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: space.md,
    gap: 2,
    overflow: "hidden",
  },
  step: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    minHeight: 60,
  },
  check: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.lineStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  checkDone: { backgroundColor: colors.accent, borderColor: colors.accent },
  checkSoon: { borderStyle: "dashed" },
});
