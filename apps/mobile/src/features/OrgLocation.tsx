import * as Location from "expo-location";
import { useState } from "react";
import { Linking, View } from "react-native";
import type { OrganizationDetailsOutput } from "@barber/shared";
import { useUpdateOrganization } from "@/features/organizations";
import { Banner, Button, space, Text } from "@/ui";

/**
 * Localização da barbearia no mapa (ADR-047): sem ela, a barbearia não aparece para clientes
 * por perto. O dono marca estando na barbearia (GPS do aparelho); salva na hora.
 */
export function OrgLocation({ org, readOnly }: { org: OrganizationDetailsOutput; readOnly: boolean }) {
  const update = useUpdateOrganization(org.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const has = org.latitude !== null && org.longitude !== null;

  async function useHere() {
    setError(null);
    setBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setError("Sem permissão de localização. Libere nas configurações do aparelho (ou do navegador) e tente de novo.");
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      await update.mutateAsync({ latitude: Number(pos.coords.latitude.toFixed(6)), longitude: Number(pos.coords.longitude.toFixed(6)) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível obter a localização.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: space.sm }} testID="org-location">
      <Text variant="label">Localização no mapa</Text>
      {has ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" }}>
          <Text variant="small" testID="org-location-set">
            Marcada ({org.latitude!.toFixed(5)}, {org.longitude!.toFixed(5)}).
          </Text>
          <Button variant="ghost" label="Ver no mapa" onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${org.latitude},${org.longitude}`)} />
        </View>
      ) : (
        <Text variant="small">Ainda não marcada: sem ela, a barbearia não aparece para clientes por perto no app.</Text>
      )}
      {!readOnly ? (
        <Button
          testID="org-location-here"
          variant="secondary"
          label={has ? "Atualizar para onde estou agora" : "Estou na barbearia: usar minha localização"}
          onPress={() => void useHere()}
          loading={busy || update.isPending}
        />
      ) : null}
      {error ? <Banner tone="error">{error}</Banner> : null}
    </View>
  );
}
