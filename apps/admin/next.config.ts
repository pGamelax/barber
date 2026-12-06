import type { NextConfig } from "next";

/**
 * Painel do SUPER_ADMIN como export estático (ADR-029/035): só HTML/JS servidos pelo Caddy,
 * sem servidor Node na VPS e sem nenhum segredo no build. Toda autorização é feita pela API.
 */
const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ["@barber/shared"],
  poweredByHeader: false,
};

export default config;
