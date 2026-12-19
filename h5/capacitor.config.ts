import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.minitv.app",
  appName: "18banana.tv",
  webDir: "dist",
  server: {
    hostname: "localhost",
    androidScheme: "https",
    // The test API uses HTTP; production builds should use an HTTPS API.
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
    backgroundColor: "#0A0A0A",
    adjustMarginsForEdgeToEdge: "auto",
    webContentsDebuggingEnabled: true,
  },
};

export default config;
