import { getItem, removeItem, setItem } from "./device-store";

/**
 * Convite aberto antes do login: guardamos o token para retomar depois de entrar ou
 * criar a conta (inclusive após confirmar o e-mail). Só no aparelho; some ao ser lido.
 */
const KEY = "barber.pending-invite";

export const savePendingInvite = (token: string) => setItem(KEY, token);

export async function takePendingInvite(): Promise<string | null> {
  const t = await getItem(KEY);
  if (t) await removeItem(KEY);
  return t;
}
