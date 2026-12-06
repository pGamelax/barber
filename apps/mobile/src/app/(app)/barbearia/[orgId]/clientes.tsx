import { colors, Icon, Screen, ScreenHeader, Text } from "@/ui";
import { StyleSheet, View } from "react-native";

/** Aba reservada: o conteúdo chega na Fase 3 (ROADMAP). */
export default function ComingSoon() {
  return (
    <Screen width="wide">
      <ScreenHeader title="Clientes" />
      <View style={styles.box} testID="coming-soon">
        <Icon name="user" size={32} color={colors.muted} />
        <Text variant="title">Em breve</Text>
        <Text variant="small" style={{ textAlign: "center", maxWidth: 320 }}>
          Quem já veio, contato, histórico e observações.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", gap: 8, paddingVertical: 64, borderRadius: 24, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.lineStrong },
});
