import type { CustomerListItem } from "@barber/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useContext, useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { CustomerDetailBody } from "@/features/CustomerDetail";
import { CustomerInsights } from "@/features/CustomerInsights";
import { useCustomerList } from "@/features/customers";
import { useOrganization } from "@/features/organizations";
import { phoneToDisplay } from "@/lib/format";
import { Avatar, Button, colors, Fab, LoadError, radius, Screen, ScreenHeader, Segmented, space, TabBarInsetContext, Tag, Text, TextField, useIsWide } from "@/ui";

/** Aba Clientes (ADR-050): busca, mais recentes ou A–Z; no computador a ficha abre ao lado. */
export default function Customers() {
  const params = useLocalSearchParams<{ orgId: string; id?: string }>();
  const { orgId } = params;
  const org = useOrganization(orgId);
  const tz = org.data?.timezone;
  const wide = useIsWide();
  const tabInset = useContext(TabBarInsetContext);
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const [order, setOrder] = useState<"recent" | "name">("recent");
  const [view, setView] = useState<"all" | "lapsed" | "birthdays">("all");
  const [selected, setSelected] = useState<string | null>(params.id ?? null);
  useEffect(() => {
    if (params.id) setSelected(params.id);
  }, [params.id]);
  // Busca depois de uma pausa na digitação.
  useEffect(() => {
    const t = setTimeout(() => setQ(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const list = useCustomerList(orgId, q, order);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const canEdit = list.data?.pages[0]?.canEdit ?? false;
  const barber = org.data?.myRole === "barber";
  const open = (c: CustomerListItem) => (wide ? setSelected(c.id) : router.push(`/barbearia/${orgId}/clientes/${c.id}` as never));
  const newCustomer = () => router.push(`/barbearia/${orgId}/clientes/novo` as never);

  const short = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit" });
  const shortWithTime = (iso: string) =>
    `${new Date(iso).toLocaleDateString("pt-BR", { timeZone: tz, weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "")} ${new Date(iso).toLocaleTimeString("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" })}`;

  const viewPicker = barber ? null : (
    <Segmented
      testID="cust-view"
      label="Mostrar"
      value={view}
      onChange={setView}
      options={[
        { value: "all", label: "Todos" },
        { value: "lapsed", label: "Sumidos" },
        { value: "birthdays", label: "Aniversários" },
      ]}
    />
  );
  const listView =
    view !== "all" ? (
      <View style={{ gap: space.md }}>
        {viewPicker}
        <CustomerInsights orgId={orgId} kind={view} onOpen={(id) => (wide ? setSelected(id) : router.push(`/barbearia/${orgId}/clientes/${id}` as never))} />
      </View>
    ) : (
    <View style={{ gap: space.md }}>
      {viewPicker}
      <TextField testID="cust-search" label="Buscar" value={query} onChangeText={setQuery} placeholder={barber ? "Nome ou telefone" : "Nome, telefone ou e-mail"} autoCapitalize="none" />
      <Segmented
        testID="cust-order"
        label="Ordem"
        value={order}
        onChange={setOrder}
        options={[
          { value: "recent", label: "Mais recentes" },
          { value: "name", label: "A–Z" },
        ]}
      />
      {list.isError ? <LoadError error={list.error} fallback="Não foi possível carregar os clientes." onRetry={() => void list.refetch()} /> : null}
      {list.isPending ? <Text>Carregando…</Text> : null}
      {list.isSuccess && items.length === 0 ? (
        <View style={styles.empty} testID="cust-empty">
          <Text variant="title">{q ? "Ninguém encontrado" : "Nenhum cliente ainda"}</Text>
          <Text variant="small" style={{ textAlign: "center" }}>
            {q ? "Confira o nome ou o telefone." : barber ? "Quem você atender aparece aqui." : "Quem agendar pelo link ou com a equipe aparece aqui."}
          </Text>
        </View>
      ) : null}
      <View style={{ borderRadius: radius.lg, overflow: "hidden", gap: 1 }}>
        {items.map((c) => {
          const on = wide && selected === c.id;
          return (
            <Pressable
              key={c.id}
              testID={`cust-${c.fullName}`}
              role="button"
              aria-label={c.fullName}
              onPress={() => open(c)}
              style={(st) => [styles.row, on && styles.rowOn, ((st as { hovered?: boolean }).hovered || st.pressed) && !on && { backgroundColor: colors.surfaceRaised }]}
            >
              <Avatar name={c.fullName} size={40} />
              <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                <Text style={{ fontWeight: "700", fontSize: 15, color: colors.text }} numberOfLines={1}>
                  {c.fullName}
                </Text>
                <Text variant="small" numberOfLines={1}>
                  {[c.phone ? phoneToDisplay(c.phone) : null, c.visits ? `${c.visits} ${c.visits === 1 ? "visita" : "visitas"}` : "nenhuma visita", c.lastVisitAt ? `última ${short(c.lastVisitAt)}` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              {c.nextAt ? <Tag tone="accent">{shortWithTime(c.nextAt)}</Tag> : null}
            </Pressable>
          );
        })}
      </View>
      {list.hasNextPage ? <Button variant="secondary" label="Carregar mais" onPress={() => void list.fetchNextPage()} loading={list.isFetchingNextPage} testID="cust-more" /> : null}
    </View>
  );

  if (wide) {
    return (
      <Screen width="full">
        <ScreenHeader title="Clientes" right={canEdit ? <Button testID="new-customer" label="+ Novo cliente" onPress={newCustomer} /> : null} />
        <View style={{ flexDirection: "row", gap: space.lg, alignItems: "flex-start" }}>
          <View style={{ width: 420, gap: space.md }}>{listView}</View>
          <View style={styles.panel} testID="cust-panel">
            {selected ? (
              <CustomerDetailBody orgId={orgId} id={selected} canSchedule={!barber} />
            ) : (
              <View style={styles.empty}>
                <Text variant="title">Escolha um cliente</Text>
                <Text variant="small">Contato, observações e histórico aparecem aqui.</Text>
              </View>
            )}
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <Screen width="wide">
        <ScreenHeader title="Clientes" eyebrow={org.data?.name} />
        {listView}
        {canEdit ? <View style={{ height: 64 }} /> : null}
      </Screen>
      {canEdit ? (
        <View style={[styles.fab, { bottom: tabInset + space.lg }]} pointerEvents="box-none">
          <Fab testID="new-customer" label="Cliente" onPress={newCustomer} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, backgroundColor: colors.surface, minHeight: 64 },
  rowOn: { backgroundColor: colors.accentSoft },
  empty: { alignItems: "center", gap: 6, paddingVertical: space.xxl, paddingHorizontal: space.lg, borderRadius: radius.lg, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.lineStrong },
  panel: { flex: 1, minWidth: 0, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.line },
  fab: { position: "absolute", right: space.lg },
});
