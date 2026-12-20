// Import this before the logger: it makes `pino` resolve to the build that bundlers use for browsers and edge runtimes.
import { registerHooks } from "node:module";

registerHooks({
  resolve: (specifier, context, next) => next(specifier === "pino" ? "pino/browser.js" : specifier, context),
});
