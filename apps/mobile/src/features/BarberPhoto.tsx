import { useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { useState } from "react";
import { View } from "react-native";
import { api } from "@/lib/api";
import { photoUrl } from "@/lib/config";
import { Avatar, Banner, Button, space, Text } from "@/ui";

/**
 * Foto do profissional: escolhe da galeria, corta quadrada, reduz para 512 px (JPEG ~50 KB)
 * e envia. Dono/gerente (com permissão) ou o próprio profissional (ADR-046).
 */
export function BarberPhoto({ orgId, barberId, name, photoId }: { orgId: string; barberId: string; name: string; photoId: string | null }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = () => Promise.all(["team", "agenda", "schedule"].map((k) => qc.invalidateQueries({ queryKey: [k] })));

  async function pick() {
    setError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted && perm.accessPrivileges !== "limited") {
      setError("Sem acesso às fotos. Libere nas configurações do aparelho.");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 1 });
    const asset = res.canceled ? null : res.assets[0];
    if (!asset) return;
    setBusy(true);
    try {
      // Quadrada (no navegador não há recorte na escolha) e pequena antes de sair do aparelho.
      const side = Math.min(asset.width, asset.height);
      const actions = [
        ...(asset.width !== asset.height ? [{ crop: { originX: (asset.width - side) / 2, originY: (asset.height - side) / 2, width: side, height: side } }] : []),
        { resize: { width: Math.min(512, side) } },
      ];
      const out = await manipulateAsync(asset.uri, actions, { compress: 0.8, format: SaveFormat.JPEG, base64: true });
      if (!out.base64) throw new Error("Não foi possível preparar a foto.");
      await api(`/v1/orgs/${orgId}/barbers/${barberId}/photo`, { method: "PUT", body: { contentType: "image/jpeg", data: out.base64 } });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível enviar a foto.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setError(null);
    setBusy(true);
    try {
      await api(`/v1/orgs/${orgId}/barbers/${barberId}/photo`, { method: "DELETE" });
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível remover a foto.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: space.md, alignItems: "flex-start" }} testID="barber-photo">
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.lg }}>
        <Avatar name={name} size={88} uri={photoUrl(photoId)} />
        <View style={{ gap: space.xs, flexShrink: 1 }}>
          <Text variant="small">Aparece na agenda e na página de agendamento.</Text>
          <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
            <Button testID="photo-pick" variant="secondary" label={photoId ? "Trocar foto" : "Adicionar foto"} onPress={() => void pick()} loading={busy} />
            {photoId ? <Button testID="photo-remove" variant="ghost" label="Remover" onPress={() => void remove()} disabled={busy} /> : null}
          </View>
        </View>
      </View>
      {error ? <Banner tone="error" testID="photo-error">{error}</Banner> : null}
    </View>
  );
}
