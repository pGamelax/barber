import { formatBRL } from "@barber/shared";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking, Platform, StyleSheet, View } from "react-native";
import { useBilling, useSubscribe } from "@/features/billing";
import { useOrganization } from "@/features/organizations";
import { goBack } from "@/features/session";
import { Banner, Button, colors, fonts, LoadError, radius, Screen, ScreenHeader, space, Tag, Text, TextField } from "@/ui";

const date = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: iso.length === 10 ? "UTC" : undefined });
const maskDoc = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 14);
  if (d.length <= 11) return d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1-$2");
  return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
};
// P-03: a assinatura é vendida pela web; nos apps de celular (iPhone e Android) só a situação.
const sellsHere = Platform.OS === "web";

/** Assinatura da barbearia (ADR-053): situação, preço por profissional e pagamento pelo Asaas. */
export default function Subscription() {
  const { orgId } = useLocalSearchParams<{ orgId: string }>();
  const org = useOrganization(orgId);
  const billing = useBilling(orgId);
  const subscribe = useSubscribe(orgId);
  const [doc, setDoc] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const b = billing.data;

  async function open(url: string) {
    if (Platform.OS === "web") window.open(url, "_blank", "noopener");
    else await Linking.openURL(url);
  }
  async function start() {
    setError(null);
    try {
      const r = await subscribe.mutateAsync({ cpfCnpj: doc, ...(name.trim() ? { billingName: name.trim() } : {}) });
      if (r.invoiceUrl) await open(r.invoiceUrl);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível assinar.");
    }
  }

  const situation = !b
    ? null
    : b.access === "blocked"
      ? { title: b.status === "trialing" ? "Teste grátis encerrado" : "Assinatura vencida", text: "Sua página de agendamento está fora do ar e o painel ficou só para consulta. Nada foi apagado: assine ou pague para voltar.", tone: "error" as const }
      : b.status === "trialing"
        ? { title: `Teste grátis · ${b.daysLeft === 1 ? "1 dia restante" : `${b.daysLeft ?? 0} dias restantes`}`, text: `Termina em ${b.trialEndsAt ? date(b.trialEndsAt) : "—"}. ${b.subscribed ? "A primeira cobrança vence nesse dia." : "Assine antes para não ficar fora do ar."}`, tone: "info" as const }
        : b.status === "past_due"
          ? { title: "Pagamento atrasado", text: `Pague até ${b.graceUntil ? date(b.graceUntil) : "—"} para sua página continuar no ar.`, tone: "error" as const }
          : { title: "Assinatura ativa", text: b.nextDueDate ? `Próxima cobrança em ${date(b.nextDueDate)}.` : "Tudo certo.", tone: "success" as const };

  return (
    <Screen>
      <ScreenHeader title="Assinatura" eyebrow={org.data?.name} onBack={() => goBack(`/barbearia/${orgId}/mais`)} backLabel="Voltar para Mais" />
      {billing.isError ? <LoadError error={billing.error} fallback="Não foi possível carregar a assinatura." onRetry={() => void billing.refetch()} /> : null}
      {billing.isPending ? <Text>Carregando…</Text> : null}
      {b && situation ? (
        <>
          <View style={[styles.card, situation.tone === "error" && { borderColor: colors.danger, borderWidth: 1 }]} testID="billing-status">
            <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.text }}>{situation.title}</Text>
            <Text variant="small">{situation.text}</Text>
          </View>

          {!sellsHere ? (
            <Banner tone="info" testID="billing-web-only">Para assinar ou pagar, acesse o painel pelo navegador.</Banner>
          ) : !b.configured ? (
            <Banner tone="info" testID="billing-soon">
              A assinatura online estará disponível em breve. Enquanto isso, aproveite o teste grátis.
            </Banner>
          ) : (
            <>
              {b.price ? (
                <View style={styles.card} testID="billing-price">
                  <Text variant="label">Seu plano</Text>
                  <View style={styles.line}>
                    <Text>Valor base</Text>
                    <Text style={{ color: colors.text }}>{formatBRL(b.price.baseCents)}</Text>
                  </View>
                  <View style={styles.line}>
                    <Text>
                      {b.price.barbers} {b.price.barbers === 1 ? "profissional" : "profissionais"} × {formatBRL(b.price.perBarberCents)}
                    </Text>
                    <Text style={{ color: colors.text }}>{formatBRL(b.price.perBarberCents * b.price.barbers)}</Text>
                  </View>
                  <View style={[styles.line, { borderTopWidth: 1, borderColor: colors.line, paddingTop: space.sm }]}>
                    <Text style={{ color: colors.text, fontWeight: "700" }}>Total por mês</Text>
                    <Text style={{ fontFamily: fonts.display, fontSize: 20, color: colors.text }} testID="billing-total">
                      {formatBRL(b.price.totalCents)}
                    </Text>
                  </View>
                  <Text variant="small">Conta quem está ativo na equipe; o valor acompanha quando você adiciona ou desativa profissionais. Pix, boleto ou cartão.</Text>
                </View>
              ) : null}

              {!b.canManage ? (
                <Banner tone="info">Só o proprietário cuida da assinatura.</Banner>
              ) : b.subscribed ? (
                <View style={styles.card}>
                  {b.invoiceUrl ? (
                    <>
                      <Text variant="small">Há uma cobrança em aberto{b.nextDueDate ? `, com vencimento em ${date(b.nextDueDate)}` : ""}.</Text>
                      <Button testID="billing-pay" label="Pagar agora" onPress={() => void open(b.invoiceUrl!)} />
                    </>
                  ) : (
                    <Text variant="small">Nenhuma cobrança em aberto. Os recibos chegam no seu e-mail.</Text>
                  )}
                  <Tag>Assinatura feita</Tag>
                </View>
              ) : (
                <View style={styles.card}>
                  <Text variant="label">Assinar</Text>
                  <Text variant="small">A primeira cobrança vence no fim do teste grátis. Depois de assinar, a página de pagamento abre para você escolher Pix, boleto ou cartão.</Text>
                  <TextField testID="billing-doc" label="CPF ou CNPJ" value={doc} onChangeText={(v) => setDoc(maskDoc(v))} keyboardType="number-pad" inputMode="numeric" placeholder="000.000.000-00" />
                  <TextField testID="billing-name" label="Nome na cobrança (opcional)" value={name} onChangeText={setName} placeholder={org.data?.name} hint="Razão social ou seu nome. Em branco, usamos o nome da barbearia." />
                  {error ? <Banner tone="error">{error}</Banner> : null}
                  <Button testID="billing-subscribe" label="Assinar e pagar" onPress={() => void start()} loading={subscribe.isPending} disabled={doc.replace(/\D/g, "").length < 11} />
                </View>
              )}
            </>
          )}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.sm, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  line: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
});
