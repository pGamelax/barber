import {
  formatBRL,
  parseBRL,
  PAYMENT_METHOD_LABEL,
  PAYMENT_METHODS,
  type AgendaAppointment,
  type PaymentMethod,
} from "@barber/shared";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useCheckout, useVoidPayment } from "@/features/cash";
import {
  Banner,
  Button,
  colors,
  fonts,
  radius,
  space,
  Text,
  TextField,
} from "@/ui";

/**
 * Receber no caixa (ADR-054), dentro do detalhe do agendamento: forma de pagamento, desconto e
 * gorjeta, com o total na hora. Já recebido: mostra o recebimento e (equipe) o estorno.
 */
export function PaymentSection({
  orgId,
  a,
  staff,
  onDone,
}: {
  orgId: string;
  a: AgendaAppointment;
  staff: boolean;
  onDone: () => void;
}) {
  const checkout = useCheckout(orgId);
  const voidPay = useVoidPayment(orgId);
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [discount, setDiscount] = useState("");
  const [tip, setTip] = useState("");
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (a.payment) {
    const p = a.payment;
    return (
      <View style={styles.card} testID="appt-paid">
        <Text variant="label" style={{ color: colors.accent }}>
          Recebido · {PAYMENT_METHOD_LABEL[p.method]}
        </Text>
        <Line label="Serviços" value={formatBRL(p.grossCents)} />
        {p.discountCents ? (
          <Line label="Desconto" value={`− ${formatBRL(p.discountCents)}`} />
        ) : null}
        <Line label="Valor recebido" value={formatBRL(p.amountCents)} strong />
        {p.tipCents ? (
          <Line
            label="Gorjeta (do profissional)"
            value={formatBRL(p.tipCents)}
          />
        ) : null}
        {staff && !voiding ? (
          <Button
            variant="ghost"
            label="Estornar recebimento"
            onPress={() => setVoiding(true)}
            testID="pay-void"
          />
        ) : null}
        {voiding ? (
          <>
            <TextField
              testID="pay-void-reason"
              label="Motivo do estorno"
              value={reason}
              onChangeText={setReason}
              maxLength={200}
              placeholder="Ex.: cobrado na forma errada"
            />
            {error ? <Banner tone="error">{error}</Banner> : null}
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <Button
                variant="danger"
                label="Confirmar estorno"
                testID="pay-void-confirm"
                loading={voidPay.isPending}
                disabled={reason.trim().length < 3}
                onPress={() =>
                  voidPay.mutate(
                    { id: p.id, reason: reason.trim() },
                    {
                      onSuccess: () => {
                        setVoiding(false);
                        setReason("");
                      },
                      onError: (e) => setError(e.message),
                    },
                  )
                }
              />
              <Button
                variant="ghost"
                label="Voltar"
                onPress={() => setVoiding(false)}
              />
            </View>
          </>
        ) : null}
      </View>
    );
  }
  if (!a.canReceive) return null;
  if (!open)
    return (
      <Button
        testID="appt-receive"
        label={`Receber ${formatBRL(a.totalPriceCents)}`}
        onPress={() => setOpen(true)}
      />
    );

  const discountCents = discount.trim() ? parseBRL(discount) : 0;
  const tipCents = tip.trim() ? parseBRL(tip) : 0;
  const invalid =
    discountCents === null ||
    tipCents === null ||
    (discountCents ?? 0) > a.totalPriceCents;
  const total = a.totalPriceCents - (discountCents ?? 0);

  function confirm() {
    if (!method || invalid) return;
    setError(null);
    checkout.mutate(
      {
        id: a.id,
        input: {
          method,
          discountCents: discountCents ?? 0,
          tipCents: tipCents ?? 0,
        },
      },
      {
        onSuccess: () => {
          setOpen(false);
          onDone();
        },
        onError: (e) => setError(e.message),
      },
    );
  }

  return (
    <View style={styles.card} testID="checkout">
      <Text variant="label">Forma de pagamento</Text>
      <View
        style={styles.methods}
        role="radiogroup"
        aria-label="Forma de pagamento"
      >
        {PAYMENT_METHODS.map((m) => {
          const on = m === method;
          return (
            <Pressable
              key={m}
              testID={`pay-method-${m}`}
              role="radio"
              aria-checked={on}
              onPress={() => setMethod(m)}
              style={[styles.method, on && styles.methodOn]}
            >
              <Text
                style={{
                  fontWeight: "700",
                  fontSize: 14,
                  color: on ? colors.onAccent : colors.text,
                }}
              >
                {PAYMENT_METHOD_LABEL[m]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <TextField
            testID="pay-discount"
            label="Desconto (R$)"
            value={discount}
            onChangeText={setDiscount}
            keyboardType="decimal-pad"
            inputMode="decimal"
            placeholder="0,00"
            error={
              discountCents === null
                ? "Valor inválido"
                : (discountCents ?? 0) > a.totalPriceCents
                  ? "Maior que o valor"
                  : undefined
            }
          />
        </View>
        <View style={{ flex: 1 }}>
          <TextField
            testID="pay-tip"
            label="Gorjeta (R$)"
            value={tip}
            onChangeText={setTip}
            keyboardType="decimal-pad"
            inputMode="decimal"
            placeholder="0,00"
            error={tipCents === null ? "Valor inválido" : undefined}
          />
        </View>
      </View>
      <Line label="Serviços" value={formatBRL(a.totalPriceCents)} />
      <Line
        label="A receber"
        value={formatBRL(Math.max(total, 0) + (tipCents ?? 0))}
        strong
        testID="pay-total"
      />
      {tipCents ? (
        <Text variant="small">
          Inclui {formatBRL(tipCents)} de gorjeta, que é do profissional.
        </Text>
      ) : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
      <View style={{ flexDirection: "row", gap: space.sm }}>
        <Button
          testID="pay-confirm"
          label="Confirmar recebimento"
          onPress={confirm}
          loading={checkout.isPending}
          disabled={!method || invalid}
        />
        <Button
          variant="ghost"
          label="Cancelar"
          onPress={() => setOpen(false)}
        />
      </View>
    </View>
  );
}

function Line({
  label,
  value,
  strong,
  testID,
}: {
  label: string;
  value: string;
  strong?: boolean;
  testID?: string;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        gap: space.md,
      }}
    >
      <Text
        style={{
          color: strong ? colors.text : colors.textSoft,
          fontWeight: strong ? "700" : "400",
        }}
      >
        {label}
      </Text>
      <Text
        testID={testID}
        style={
          strong
            ? { fontFamily: fonts.display, fontSize: 18, color: colors.text }
            : { color: colors.text }
        }
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.sm,
  },
  methods: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  method: {
    minHeight: 40,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    justifyContent: "center",
  },
  methodOn: { backgroundColor: colors.accent, borderColor: colors.accent },
});
