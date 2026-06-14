import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/auth": "http://localhost:3000",
      "/tickets": "http://localhost:3000",
      "/metrics": "http://localhost:3000",
      "/events": { target: "http://localhost:3000", changeOrigin: true },
    },
  },
});
