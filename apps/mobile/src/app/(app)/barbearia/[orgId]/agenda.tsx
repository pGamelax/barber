import { colors, Icon, Screen, ScreenHeader, Text } from "@/ui";
import { StyleSheet, View } from "react-native";

/** Aba reservada: o conteúdo chega na Fase 3 (ROADMAP). */
export default function ComingSoon() {
  return (
    <Screen width="wide">
      <ScreenHeader title="Agenda" />
      <View style={styles.box} testID="coming-soon">
        <Icon name="calendar" size={32} color={colors.muted} />
        <Text variant="title">Em breve</Text>
        <Text variant="small" style={{ textAlign: "center", maxWidth: 320 }}>
          Os horários do dia, da semana e do mês, por profissional. Chega junto com o agendamento.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", gap: 8, paddingVertical: 64, borderRadius: 24, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.lineStrong },
});
