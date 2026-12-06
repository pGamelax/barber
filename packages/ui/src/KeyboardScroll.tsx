import type { ReactNode } from "react";
import { ScrollView, type StyleProp, type ViewStyle } from "react-native";

/**
 * Rolagem das telas. No navegador o próprio browser mantém o campo focado visível;
 * no celular a versão `.native.tsx` sobe o conteúdo acima do teclado.
 */
export function KeyboardScroll({ children, contentContainerStyle }: { children: ReactNode; contentContainerStyle?: StyleProp<ViewStyle> }) {
  return (
    <ScrollView contentContainerStyle={contentContainerStyle} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  );
}

/** Provedor do teclado: só faz algo no celular (ver `.native.tsx`). */
export function KeyboardRoot({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
