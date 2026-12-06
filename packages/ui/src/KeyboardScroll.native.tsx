import type { ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { KeyboardAwareScrollView, KeyboardProvider } from "react-native-keyboard-controller";

/**
 * No celular: ao focar um campo, a tela rola para ele ficar acima do teclado (com folga para
 * a mensagem de erro embaixo do campo). Mesma API da versão web.
 */
export function KeyboardScroll({ children, contentContainerStyle }: { children: ReactNode; contentContainerStyle?: StyleProp<ViewStyle> }) {
  return (
    <KeyboardAwareScrollView bottomOffset={32} contentContainerStyle={contentContainerStyle} keyboardShouldPersistTaps="handled">
      {children}
    </KeyboardAwareScrollView>
  );
}

export function KeyboardRoot({ children }: { children: ReactNode }) {
  return <KeyboardProvider>{children}</KeyboardProvider>;
}
