import {
  formatBRL,
  parseBRL,
  PAYMENT_METHOD_LABEL,
  PAYMENT_METHODS,
} from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { addDays, dayLabel, todayIn } from "@/features/agenda";
import { useCashDay, useCloseCash } from "@/features/cash";
import { useOrganization } from "@/features/organizations";
import {
  Banner,
  Button,
  colors,
  fonts,
  IconButton,
  LoadError,
  radius,
  Screen,
  ScreenHeader,
  space,
  Tag,
  Text,
  TextField,
  useIsWide,
} from "@/ui";

/** Financeiro (Fase 5): caixa do dia — recebido por forma, a receber, lançamentos e fechamento. */
export default function Finance() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const org = useOrganization(orgId);
  const today = todayIn(org.data?.timezone);
  const [date, setDate] = useState<string | null>(null);
  const day = date ?? today;
  const cash = useCashDay(orgId, org.data ? day : undefined);
  const close = useCloseCash(orgId);
  const wide = useIsWide();
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const c = cash.data;

  function doClose() {
    const cents = parseBRL(counted);
    if (cents === null) return setError("Informe o valor contado, ex.: 350,00");
    setError(null);
    close.mutate(
      {
        date: day,
        input: { countedCashCents: cents, note: note.trim() || undefined },
      },
      { onError: (e) => setError(e.message), onSuccess: () => setCounted("") },
    );
  }

  const totals = c ? (
    <View style={styles.grid}>
      <Big
        label="Recebido"
        value={formatBRL(c.totals.amountCents)}
        testID="cash-total"
        accent
      />
      <Big label="Atendimentos" value={String(c.totals.count)} />
      <Big label="Gorjetas" value={formatBRL(c.totals.tipCents)} />
      <Big label="Descontos" value={formatBRL(c.totals.discountCents)} />
    </View>
  ) : null;

  const byMethod = c ? (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Por forma de pagamento</Text>
      {PAYMENT_METHODS.filter(
        (m) => c.totals.byMethod[m] || m === "cash" || m === "pix",
      ).map((m) => (
        <View key={m} style={styles.line} testID={`cash-method-${m}`}>
          <Text>{PAYMENT_METHOD_LABEL[m]}</Text>
          <Text style={{ color: colors.text, fontWeight: "600" }}>
            {formatBRL(c.totals.byMethod[m])}
          </Text>
        </View>
      ))}
    </View>
  ) : null;

  const closing = c ? (
    <View style={styles.card} testID="cash-closing">
      <Text style={styles.cardTitle}>Fechar o caixa</Text>
      <View style={styles.line}>
        <Text>Dinheiro esperado na gaveta</Text>
        <Text
          style={{ color: colors.text, fontWeight: "700" }}
          testID="cash-expected"
        >
          {formatBRL(c.totals.expectedCashCents)}
        </Text>
      </View>
      <Text variant="small">
        Recebimentos em dinheiro mais as gorjetas pagas em dinheiro.
      </Text>
      {c.closing ? (
        <Banner
          tone={c.closing.differenceCents === 0 ? "success" : "error"}
          testID="cash-closed"
        >
          {`Fechado por ${c.closing.closedByName}: contado ${formatBRL(c.closing.countedCashCents)}${c.closing.differenceCents === 0 ? ", sem diferença." : `, diferença de ${c.closing.differenceCents > 0 ? "+" : "−"}${formatBRL(Math.abs(c.closing.differenceCents))}.`}${c.closing.note ? ` ${c.closing.note}` : ""}`}
        </Banner>
      ) : null}
      <TextField
        testID="cash-counted"
        label={c.closing ? "Contar de novo (R$)" : "Dinheiro contado (R$)"}
        value={counted}
        onChangeText={setCounted}
        keyboardType="decimal-pad"
        inputMode="decimal"
        placeholder="0,00"
      />
      <TextField
        label="Observação (opcional)"
        value={note}
        onChangeText={setNote}
        maxLength={300}
      />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Button
        testID="cash-close"
        variant={c.closing ? "secondary" : "primary"}
        label={c.closing ? "Fechar de novo" : "Fechar caixa"}
        onPress={doClose}
        loading={close.isPending}
        disabled={!counted.trim()}
      />
    </View>
  ) : null;

  const lists = c ? (
    <>
      {c.unpaid.length ? (
        <View style={{ gap: space.sm }}>
          <Text style={styles.cardTitle}>A receber</Text>
          {c.unpaid.map((u) => (
            <Pressable
              key={u.appointmentId}
              testID={`cash-unpaid-${u.customerName}`}
              role="link"
              onPress={() =>
                router.push(
                  `/barbearia/${orgId}/agenda/${u.appointmentId}?data=${day}` as never,
                )
              }
              style={({ pressed }) => [
                styles.row,
                pressed && { backgroundColor: colors.surfaceRaised },
              ]}
            >
              <Text
                style={{ width: 52, color: colors.text, fontWeight: "700" }}
              >
                {u.time}
              </Text>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: "600" }}>
                  {u.customerName}
                </Text>
                <Text variant="small">{u.barberName}</Text>
              </View>
              <Tag tone="accent">{formatBRL(u.totalPriceCents)}</Tag>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={{ gap: space.sm }}>
        <Text style={styles.cardTitle}>Recebimentos</Text>
        {c.payments.length === 0 ? (
          <Text variant="small">Nenhum recebimento neste dia.</Text>
        ) : null}
        {c.payments.map((p) => (
          <View
            key={p.id}
            style={[styles.row, p.voided && { opacity: 0.55 }]}
            testID={`cash-pay-${p.customerName}`}
          >
            <Text style={{ width: 52, color: colors.text, fontWeight: "700" }}>
              {p.time}
            </Text>
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                style={{
                  color: colors.text,
                  fontWeight: "600",
                  textDecorationLine: p.voided ? "line-through" : "none",
                }}
              >
                {p.customerName}
              </Text>
              <Text variant="small" numberOfLines={1}>
                {p.services.join(" + ")} · {p.barberName}
                {p.voided ? ` · estornado: ${p.voidReason}` : ""}
              </Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={{ color: colors.text, fontWeight: "700" }}>
                {formatBRL(p.amountCents)}
              </Text>
              <Text variant="small">
                {PAYMENT_METHOD_LABEL[p.method]}
                {p.tipCents ? ` · +${formatBRL(p.tipCents)}` : ""}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </>
  ) : null;

  return (
    <Screen width={wide ? "full" : "wide"}>
      <ScreenHeader title="Financeiro" eyebrow={org.data?.name} />
      <View style={styles.nav}>
        <IconButton
          icon="back"
          label="Dia anterior"
          onPress={() => setDate(addDays(day, -1))}
          testID="cash-prev"
        />
        <Text
          variant="title"
          style={{ flex: wide ? undefined : 1, textAlign: "center" }}
          testID="cash-date"
        >
          Caixa · {day === today ? "hoje" : dayLabel(day)}
        </Text>
        <IconButton
          icon="chevron"
          label="Próximo dia"
          onPress={() => setDate(addDays(day, 1))}
          testID="cash-next"
        />
        {day !== today ? (
          <Button variant="ghost" label="Hoje" onPress={() => setDate(null)} />
        ) : null}
      </View>
      {cash.isError ? (
        <LoadError
          error={cash.error}
          fallback="Não foi possível carregar o caixa."
          onRetry={() => void cash.refetch()}
        />
      ) : null}
      {cash.isPending ? <Text>Carregando…</Text> : null}
      {c ? (
        wide ? (
          <View
            style={{
              flexDirection: "row",
              gap: space.lg,
              alignItems: "flex-start",
            }}
          >
            <View style={{ flex: 3, gap: space.lg, minWidth: 0 }}>
              {totals}
              {lists}
            </View>
            <View style={{ flex: 2, gap: space.lg, maxWidth: 420 }}>
              {byMethod}
              {closing}
            </View>
          </View>
        ) : (
          <>
            {totals}
            {byMethod}
            {lists}
            {closing}
          </>
        )
      ) : null}
    </Screen>
  );
}

function Big({
  label,
  value,
  accent,
  testID,
}: {
  label: string;
  value: string;
  accent?: boolean;
  testID?: string;
}) {
  return (
    <View
      style={[styles.big, accent && { backgroundColor: colors.accentSoft }]}
    >
      <Text variant="small" style={{ fontSize: 12, lineHeight: 16 }}>
        {label}
      </Text>
      <Text
        testID={testID}
        style={{
          fontFamily: fonts.display,
          fontSize: 22,
          color: accent ? colors.accent : colors.text,
        }}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: "row", alignItems: "center", gap: space.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  big: {
    flexGrow: 1,
    flexBasis: 140,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    gap: 2,
  },
  card: {
    gap: space.sm,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  cardTitle: { fontFamily: fonts.display, fontSize: 17, color: colors.text },
  line: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: space.md,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
});
