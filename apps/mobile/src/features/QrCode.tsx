import qrcode from "qrcode-generator";
import { useMemo } from "react";
import { View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

const QUIET = 4; // margem branca exigida pelos leitores (em módulos)

/** Caminho SVG dos módulos escuros do QR code (correção de erro M), com a margem já somada. */
export function qrPath(text: string): { d: string; size: number } {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.isDark(r, c)) d += `M${c + QUIET} ${r + QUIET}h1v1h-1z`;
  return { d, size: n + QUIET * 2 };
}

/** SVG completo, para imprimir (web). */
export function qrSvg(text: string, px = 512): string {
  const { d, size } = qrPath(text);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#15171c"/></svg>`;
}

/** QR code do link da barbearia (ADR-048): preto no branco, sempre legível pela câmera. */
export function QrCode({
  value,
  size = 200,
  testID,
}: {
  value: string;
  size?: number;
  testID?: string;
}) {
  const { d, size: n } = useMemo(() => qrPath(value), [value]);
  // Tamanho múltiplo do número de módulos: bordas nítidas, sem meio-pixel borrado.
  const px = Math.max(1, Math.floor(size / n)) * n;
  return (
    <View
      testID={testID}
      role="img"
      aria-label={`QR code do link ${value}`}
      style={{ width: px, height: px, borderRadius: 8, overflow: "hidden" }}
    >
      <Svg width={px} height={px} viewBox={`0 0 ${n} ${n}`}>
        <Rect width={n} height={n} fill="#ffffff" />
        <Path d={d} fill="#15171c" />
      </Svg>
    </View>
  );
}
