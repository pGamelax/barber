/** URL da API (definida em .env como EXPO_PUBLIC_API_URL; valor público, embutido no app). */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3333").replace(/\/$/, "");
export const APP_SCHEME = "barber";
