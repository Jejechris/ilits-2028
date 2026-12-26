import { defineConfig } from "@playwright/test";

for (const variable of ["NEXT_PUBLIC_SUPABASE_URL", "TEST_DATABASE_URL"]) {
  const value = process.env[variable];
  if (!value || new URL(value).hostname !== "127.0.0.1") {
    throw new Error(`${variable} harus mengarah ke stack Supabase uji di loopback.`);
  }
}

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  expect: { timeout: 10_000 },
  use: { baseURL: "http://127.0.0.1:3000", actionTimeout: 10_000, navigationTimeout: 10_000 },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1",
    url: "http://127.0.0.1:3000",
    reuseExistingServer: false,
    stderr: "pipe",
  },
});
