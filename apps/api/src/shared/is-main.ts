import { pathToFileURL } from "node:url";

/**
 * Verdadeiro quando o arquivo foi executado diretamente (`tsx arquivo.ts`), e não importado.
 * Usa pathToFileURL porque no Windows process.argv[1] vem como "C:\...", e uma comparação
 * manual com "file://" + caminho nunca bate (o script terminaria sem fazer nada).
 */
export function isMain(importMetaUrl: string): boolean {
  const entry = process.argv[1];
  return !!entry && pathToFileURL(entry).href === importMetaUrl;
}
