import { getItem, setItem } from "./device-store";

/** Última barbearia aberta neste aparelho: o app volta direto para ela. */
const KEY = "barber.last-org";
export const saveLastOrg = (orgId: string) => setItem(KEY, orgId);
export const getLastOrg = () => getItem(KEY);
