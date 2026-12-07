import { whatsappLink, whatsappText } from "@barber/shared";
import { useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { useCustomerInsights } from "@/features/customers";
import { useOrganization } from "@/features/organizations";
import { shareUrl } from "@/lib/config";
import { phoneToDisplay } from "@/lib/format";
import { Avatar, Button, ChoiceChips, colors, LoadError, radius, space, Tag, Text } from "@/ui";

const PERIODS = [30, 45, 60, 90].map((v) => ({ value: v, label: `${v} dias` }));

/**
 * Relacionamento (entrega E): clientes sumidos e aniversariantes da semana, cada um com o botão
 * que abre o WhatsApp com a mensagem pronta (P-34). Tocar no nome abre a ficha.
 */
export function CustomerInsights({ orgId, kind, onOpen }: { orgId: string; kind: "lapsed" | "birthdays"; onOpen: (id: string) => void }) {
  const org = useOrganization(orgId);
  const [days, setDays] = useState(45);
  const q = useCustomerInsights(orgId, days, true);
  const name = org.data?.name ?? "barbearia";
  const bookingUrl = org.data?.isPublished ? shareUrl(org.data.slug) : null;
  const tz = org.data?.timezone;
  const short = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit", year: "2-digit" });

  const row = (p: { id: string; fullName: string; phone: string | null; meta: string; tag?: string | null; text: string; label: string }) => (
    <View key={p.id} style={styles.row} testID={`ins-${p.fullName}`}>
      <Pressable role="button" aria-label={p.fullName} onPress={() => onOpen(p.id)} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: space.md, minWidth: 0 }}>
        <Avatar name={p.fullName} size={40} />
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text style={{ fontWeight: "700", fontSize: 15, color: colors.text }} numberOfLines={1}>
            {p.fullName}
          </Text>
          <Text variant="small" numberOfLines={1}>
            {p.meta}
          </Text>
        </View>
      </Pressable>
      {p.tag ? <Tag tone="accent">{p.tag}</Tag> : null}
      {p.phone ? (
        <Button testID={`ins-wa-${p.fullName}`} variant="secondary" label={p.label} onPress={() => void Linking.openURL(whatsappLink(p.phone!, p.text))} />
      ) : (
        <Text variant="small">sem telefone</Text>
      )}
    </View>
  );

  return (
    <View style={{ gap: space.md }}>
      {kind === "lapsed" ? (
        <ChoiceChips testID="ins-days" label="Sem vir há mais de" value={days} options={PERIODS} onChange={setDays} />
      ) : (
        <Text variant="small">Aniversários de hoje até os próximos 7 dias. Cadastre a data na ficha do cliente.</Text>
      )}
      {q.isError ? <LoadError error={q.error} fallback="Não foi possível carregar." onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <Text>Carregando…</Text> : null}
      {q.data && kind === "lapsed" ? (
        q.data.lapsed.length ? (
          <View style={styles.list}>
            {q.data.lapsed.map((c) =>
              row({
                id: c.id,
                fullName: c.fullName,
                phone: c.phone,
                meta: `${c.daysAway} dias sem vir · última ${short(c.lastVisitAt)} · ${c.visits} ${c.visits === 1 ? "visita" : "visitas"}${c.phone ? ` · ${phoneToDisplay(c.phone)}` : ""}`,
                text: whatsappText.comeBack({ customerName: c.fullName, organizationName: name, bookingUrl }),
                label: "Chamar",
              }),
            )}
          </View>
        ) : (
          <Text variant="small" testID="ins-empty">
            Ninguém sumido há mais de {days} dias. Boa!
          </Text>
        )
      ) : null}
      {q.data && kind === "birthdays" ? (
        q.data.birthdays.length ? (
          <View style={styles.list}>
            {q.data.birthdays.map((c) =>
              row({
                id: c.id,
                fullName: c.fullName,
                phone: c.phone,
                meta: `${c.date.slice(8, 10)}/${c.date.slice(5, 7)}${c.turning ? ` · faz ${c.turning} anos` : ""}${c.phone ? ` · ${phoneToDisplay(c.phone)}` : ""}`,
                tag: c.daysUntil === 0 ? "Hoje!" : c.daysUntil === 1 ? "Amanhã" : null,
                text: whatsappText.birthday({ customerName: c.fullName, organizationName: name, bookingUrl }),
                label: "Parabenizar",
              }),
            )}
          </View>
        ) : (
          <Text variant="small" testID="ins-empty">
            Nenhum aniversário nos próximos 7 dias.
          </Text>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { borderRadius: radius.lg, overflow: "hidden", gap: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, backgroundColor: colors.surface, minHeight: 64 },
});
