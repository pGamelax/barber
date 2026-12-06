import { ErrorCode, cepLocationOutput, cepLookupOutput } from "@barber/shared";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Guards } from "../../auth/guards.js";
import { AppError } from "../../shared/errors.js";
import { CepUnavailableError, type CepService } from "./cep.js";

/**
 * GET /v1/cep/:cep — preenchimento automático de endereço.
 * Exige login (não é um proxy aberto) e tem limite próprio por usuário/IP.
 */
export function addressRoutes(cep: CepService, guards: Guards) {
  return async (app: FastifyInstance) => {
    const r = app.withTypeProvider<ZodTypeProvider>();
    r.get(
      "/v1/cep/:cep",
      {
        onRequest: guards.requireSession,
        config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
        schema: {
          params: z.object({ cep: z.string().transform((v) => v.replace(/\D/g, "")).pipe(z.string().length(8, "CEP com 8 dígitos")) }),
          response: { 200: cepLookupOutput },
        },
      },
      async (request) => {
        try {
          const result = await cep.lookup(request.params.cep);
          if (!result.found) throw new AppError(ErrorCode.CEP_NOT_FOUND, 404, "CEP não encontrado");
          return result.address;
        } catch (err) {
          if (err instanceof CepUnavailableError) {
            throw new AppError(ErrorCode.CEP_SERVICE_UNAVAILABLE, 503, "Busca de CEP indisponível no momento. Preencha o endereço manualmente.");
          }
          throw err;
        }
      },
    );

    // Cliente sem localização liberada: procura barbearias perto de um CEP (ADR-047).
    // Pública (o cliente pode não ter conta), com limite próprio por IP.
    r.get(
      "/v1/public/cep/:cep/location",
      {
        config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
        schema: {
          params: z.object({ cep: z.string().transform((v) => v.replace(/\D/g, "")).pipe(z.string().length(8, "CEP com 8 dígitos")) }),
          response: { 200: cepLocationOutput },
        },
      },
      async (request) => {
        try {
          const loc = await cep.locate(request.params.cep);
          if (!loc) throw new AppError(ErrorCode.CEP_NOT_FOUND, 404, "Não encontramos a localização deste CEP. Libere a localização do aparelho ou tente outro CEP.");
          return loc;
        } catch (err) {
          if (err instanceof CepUnavailableError) {
            throw new AppError(ErrorCode.CEP_SERVICE_UNAVAILABLE, 503, "Busca por CEP indisponível no momento. Libere a localização do aparelho.");
          }
          throw err;
        }
      },
    );
  };
}
