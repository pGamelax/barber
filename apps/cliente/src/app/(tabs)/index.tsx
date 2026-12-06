import { formatBRL, NEARBY_RADII_KM } from "@barber/shared";
import * as Location from "expo-location";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { locateCep, useNearby } from "@/features/booking";
import { getItem, setItem } from "@/lib/device-store";
import { Banner, Brand, Button, colors, fonts, Icon, radius, Screen, space, Text, TextField } from "@/ui";

type Where = { lat: number; lng: number; label: string };
const RADIUS_KEY = "barber.cliente.raio";

/**
 * Início do app do cliente (ADR-047): barbearias publicadas perto de você, dentro do raio
 * escolhido. Localização do aparelho; sem permissão, pelo CEP.
 */
export default function Nearby() {
  const [where, setWhere] = useState<Where | null>(null);
  const [radiusKm, setRadiusKm] = useState<number>(5);
  const [status, setStatus] = useState<"idle" | "locating" | "denied" | "error">("idle");
  const [cep, setCep] = useState("");
  const [cepError, setCepError] = useState<string | null>(null);
  const [cepBusy, setCepBusy] = useState(false);
  const [askCep, setAskCep] = useState(false);
  const nearby = useNearby(where, radiusKm);

  useEffect(() => {
    void getItem(RADIUS_KEY).then((v) => {
      const n = Number(v);
      if ((NEARBY_RADII_KM as readonly number[]).includes(n)) setRadiusKm(n);
    });
    void locate(false);
  }, []);

  async function locate(ask: boolean) {
    setStatus("locating");
    try {
      let perm = await Location.getForegroundPermissionsAsync();
      // Pede quando a pessoa toca em "usar minha localização" ou na primeira abertura.
      if (!perm.granted && (ask || perm.canAskAgain)) perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return setStatus("denied");
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setWhere({ lat: pos.coords.latitude, lng: pos.coords.longitude, label: "Sua localização" });
      setAskCep(false);
      setStatus("idle");
    } catch {
      setStatus("error");
    }
  }

  async function byCep() {
    setCepError(null);
    const digits = cep.replace(/\D/g, "");
    if (digits.length !== 8) return setCepError("Digite os 8 números do CEP.");
    setCepBusy(true);
    try {
      const loc = await locateCep(digits);
      setWhere({ lat: loc.latitude, lng: loc.longitude, label: `CEP ${loc.cep} · ${loc.city}` });
      setAskCep(false);
    } catch (e) {
      setCepError(e instanceof Error ? e.message : "Não encontramos esse CEP.");
    } finally {
      setCepBusy(false);
    }
  }

  function pickRadius(km: number) {
    setRadiusKm(km);
    void setItem(RADIUS_KEY, String(km));
  }

  const items = nearby.data ?? [];
  const needPlace = !where && (status === "denied" || status === "error" || askCep);

  return (
    <Screen>
      <Brand />
      <Text variant="display">Barbearias perto de você</Text>

      <View style={styles.place}>
        <Icon name="home" size={18} color={colors.accent} />
        <Text style={{ flex: 1, color: colors.text, fontWeight: "600" }} numberOfLines={1} testID="place-label">
          {where ? where.label : status === "locating" ? "Procurando sua localização…" : "Escolha onde procurar"}
        </Text>
        <Pressable testID="change-place" role="button" onPress={() => setAskCep((v) => !v)} style={styles.change}>
          <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 13 }}>{where ? "Trocar" : "Usar CEP"}</Text>
        </Pressable>
      </View>

      {needPlace || askCep ? (
        <View style={styles.box}>
          {status === "denied" ? <Text variant="small">Sem acesso à localização. Digite um CEP para procurar por perto dele.</Text> : null}
          <View style={{ flexDirection: "row", gap: space.sm, alignItems: "flex-end" }}>
            <View style={{ flex: 1 }}>
              <TextField
                testID="cep"
                label="CEP"
                value={cep}
                onChangeText={(t) => setCep(t.replace(/\D/g, "").slice(0, 8).replace(/^(\d{5})(\d)/, "$1-$2"))}
                keyboardType="number-pad"
                inputMode="numeric"
                placeholder="01310-100"
                maxLength={9}
                error={cepError ?? undefined}
                onSubmitEditing={() => void byCep()}
              />
            </View>
            <Button testID="cep-search" label="Buscar" onPress={() => void byCep()} loading={cepBusy} />
          </View>
          <Button variant="ghost" label="Usar minha localização" onPress={() => void locate(true)} testID="use-location" />
        </View>
      ) : null}

      <View style={{ gap: space.sm }}>
        <Text variant="label">Raio</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {NEARBY_RADII_KM.map((km) => {
            const on = km === radiusKm;
            return (
              <Pressable key={km} testID={`radius-${km}`} role="radio" aria-checked={on} onPress={() => pickRadius(km)} style={[styles.chip, on && styles.chipOn]}>
                <Text style={{ fontWeight: "700", fontSize: 14, color: on ? colors.bg : colors.text }}>{km} km</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {nearby.error ? <Banner tone="error">{nearby.error.message}</Banner> : null}
      {where && nearby.isPending ? <Text variant="small">Buscando barbearias…</Text> : null}
      {where && nearby.isSuccess ? (
        <Text variant="small" testID="result-count">
          {items.length === 0
            ? `Nenhuma barbearia em até ${radiusKm} km.${radiusKm < 20 ? " Aumente o raio." : ""}`
            : `${items.length} ${items.length === 1 ? "barbearia" : "barbearias"} em até ${radiusKm} km`}
        </Text>
      ) : null}

      <View style={{ gap: space.sm }}>
        {items.map((o) => (
          <Pressable
            key={o.slug}
            testID={`shop-${o.slug}`}
            role="link"
            aria-label={`${o.name}, a ${o.distanceKm} km`}
            onPress={() => router.push(`/b/${o.slug}` as never)}
            style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surfaceRaised }]}
          >
            <View style={styles.mark}>
              <Icon name="scissors" size={22} color={colors.bg} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.text }} numberOfLines={1}>
                {o.name}
              </Text>
              <Text variant="small" numberOfLines={1}>
                {[o.district, o.city].filter(Boolean).join(", ") || "Endereço não informado"}
              </Text>
              {o.priceFromCents !== null ? <Text variant="small">a partir de {formatBRL(o.priceFromCents)}</Text> : null}
            </View>
            <View style={styles.distance}>
              <Text style={{ fontWeight: "700", fontSize: 13, color: colors.text }} testID={`distance-${o.slug}`}>
                {o.distanceKm < 1 ? `${Math.round(o.distanceKm * 1000)} m` : `${o.distanceKm.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`}
              </Text>
            </View>
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  place: { flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, paddingLeft: space.lg, borderRadius: radius.pill, backgroundColor: colors.surface },
  change: { minHeight: 36, justifyContent: "center", paddingHorizontal: space.sm },
  box: { gap: space.sm, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface },
  chip: { minHeight: 40, minWidth: 64, alignItems: "center", paddingHorizontal: space.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.lineStrong, justifyContent: "center" },
  chipOn: { backgroundColor: colors.cream, borderColor: colors.cream },
  card: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.lg, backgroundColor: colors.surface, minHeight: 76 },
  mark: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.cream, alignItems: "center", justifyContent: "center" },
  distance: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised },
});
