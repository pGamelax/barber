import { Text as RNText, type TextProps } from "react-native";
import { type } from "./theme";

type Variant = keyof typeof type;

export function Text({ variant = "body", style, ...props }: TextProps & { variant?: Variant }) {
  const role = variant === "display" || variant === "title" ? "header" : undefined;
  return <RNText accessibilityRole={role} {...props} style={[type[variant], style]} />;
}
