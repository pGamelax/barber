/**
 * Desenvolvimento no celular: o Expo Go se identifica como `exp://<IP do computador>:8081` e o
 * navegador do celular como `http://<IP>:8081`. Fora de produção, origens de rede privada
 * (localhost, 10.x, 172.16–31.x, 192.168.x) são aceitas sem editar TRUSTED_ORIGINS a cada
 * troca de Wi-Fi. Em produção vale só a lista configurada.
 */
const PRIVATE_HOST = /^(localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;

export function isDevLanOrigin(origin: string | null | undefined): origin is string {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    return (u.protocol === "exp:" || u.protocol === "http:") && PRIVATE_HOST.test(u.hostname);
  } catch {
    return false;
  }
}
