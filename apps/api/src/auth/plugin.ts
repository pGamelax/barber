import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Auth } from "./auth.js";

/**
 * Monta o Better Auth em /v1/auth/* convertendo a requisição Fastify em Request (Fetch API).
 */
export function registerAuthRoutes(app: FastifyInstance, auth: Auth): void {
  app.route({
    method: ["GET", "POST"],
    url: "/v1/auth/*",
    handler: async (request: FastifyRequest, reply: FastifyReply) => {
      const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
      const headers = fromNodeHeaders(request.headers);
      // Rate limit do Better Auth usa este cabeçalho: definimos com o IP que o Fastify confia
      // (trustProxy), descartando qualquer valor enviado pelo cliente.
      headers.set("x-forwarded-for", request.ip);
      const body =
        request.method !== "GET" && request.body !== undefined ? JSON.stringify(request.body) : undefined;
      const response = await auth.handler(new Request(url, { method: request.method, headers, body }));

      reply.status(response.status);
      response.headers.forEach((value, key) => {
        if (key.toLowerCase() !== "set-cookie") reply.header(key, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length > 0) reply.header("set-cookie", cookies);
      return reply.send(response.body ? await response.text() : null);
    },
  });
}

export async function getSessionFromRequest(auth: Auth, request: FastifyRequest) {
  return auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
}
