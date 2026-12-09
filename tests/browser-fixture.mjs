import { resolve } from "node:path";
import { build } from "vite";

// Bundle real application components with the project's normal React compiler and a fixture Supabase URL.
export async function browserFixture(name, source) {
  const entry = resolve(name + "-fixture.tsx");
  const outputs = await build({
    plugins: [
      {
        name,
        resolveId: (id) => (id === entry ? entry : null),
        load: (id) => (id === entry ? source : null),
      },
    ],
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env.VITE_SUPABASE_URL": '"https://supabase.test"',
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": '"test-key"',
    },
    logLevel: "silent",
    build: { write: false, lib: { entry, formats: ["iife"], name: "browserFixture" } },
  });
  const output = outputs[0].output;
  return async (page) => {
    await page.addStyleTag({
      content: output.find((entry) => entry.fileName.endsWith(".css")).source,
    });
    await page.addScriptTag({
      content: output.find((entry) => entry.type === "chunk").code,
    });
  };
}
