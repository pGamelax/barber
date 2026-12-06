import { Platform, useWindowDimensions } from "react-native";
import { WIDE_BREAKPOINT } from "./theme";

/**
 * Densidade de computador: no navegador com tela larga, botões e campos ficam mais baixos e o
 * texto dos controles um pouco menor, como num sistema de mesa (mouse, não dedo). Celular e
 * tablet continuam com alvos de toque de 48 px.
 */
export function useDense(): boolean {
  const { width } = useWindowDimensions();
  return Platform.OS === "web" && width >= WIDE_BREAKPOINT;
}
