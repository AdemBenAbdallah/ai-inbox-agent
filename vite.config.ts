import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    tailwindcss(),
    cloudflare(
      command === "serve"
        ? {
            // `pnpm dev` calls the real Workers AI (remote binding), which draws on the same
            // account-wide free allowance as production — so local dev gets a smaller budget.
            config: (c) => ({ vars: { ...c.vars, AI_DAILY_NEURON_BUDGET: "500", AI_DAILY_CAP: "60" } }),
          }
        : {},
    ),
  ],
}));
