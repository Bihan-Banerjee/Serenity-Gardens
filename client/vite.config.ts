import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    // Bound to localhost. host: "::" served the dev server on every network
    // interface, which is the stated precondition for GHSA-p4f5-76q4-ffq7, the
    // critical dev-server RCE patched in 7.3.8: anyone on the same network
    // could reach it. Nothing here needs LAN access by default, and testing
    // from another device is still one flag away with `npm run dev -- --host`.
    // This block does not affect the production build Vercel serves.
    port: 8080,
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
