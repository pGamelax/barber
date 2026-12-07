import { z } from "zod";

/** Push no celular (ADR-052): o app registra o token do aparelho para a conta logada. */
export const PUSH_APPS = ["gestao", "cliente"] as const;
export type PushApp = (typeof PUSH_APPS)[number];
export const pushToken = z.string().regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$/, "token de push inválido");
export const registerPushTokenInput = z.object({ token: pushToken, app: z.enum(PUSH_APPS), platform: z.enum(["ios", "android"]) }).strict();
export type RegisterPushTokenInput = z.infer<typeof registerPushTokenInput>;
export const removePushTokenInput = z.object({ token: pushToken }).strict();
