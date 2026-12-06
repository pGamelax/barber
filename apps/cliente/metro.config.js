// Metro no monorepo (pnpm, node_modules "hoisted").
const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");
const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];

// @barber/shared é TypeScript "NodeNext" (imports terminam em .js apontando para .ts).
// Metro não faz essa troca sozinho: tentamos o .ts correspondente antes do .js.
const sharedDir = path.resolve(workspaceRoot, "packages/shared");
const defaultResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = defaultResolve ?? context.resolveRequest;
  if (moduleName.startsWith(".") && moduleName.endsWith(".js") && context.originModulePath.startsWith(sharedDir)) {
    try {
      return resolve(context, moduleName.replace(/\.js$/, ".ts"), platform);
    } catch {
      /* cai no padrão */
    }
  }
  return resolve(context, moduleName, platform);
};

module.exports = config;
