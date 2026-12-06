import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { isMain } from "../src/shared/is-main.js";

describe("isMain", () => {
  const original = process.argv[1] ?? "";
  afterEach(() => {
    process.argv[1] = original;
  });

  it("reconhece o arquivo executado e ignora quando é importado", () => {
    process.argv[1] = "/repo/apps/api/src/infra/db/migrate.ts";
    expect(isMain(pathToFileURL("/repo/apps/api/src/infra/db/migrate.ts").href)).toBe(true);
    expect(isMain(pathToFileURL("/repo/apps/api/src/outro.ts").href)).toBe(false);
  });

  it("caminhos com espaço e acento (comuns no Windows) também batem", () => {
    process.argv[1] = "/Users/pedro/Meus Documentos/barbearia ação/migrate.ts";
    expect(isMain(pathToFileURL("/Users/pedro/Meus Documentos/barbearia ação/migrate.ts").href)).toBe(true);
  });
});
