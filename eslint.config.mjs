// SPDX-License-Identifier: Apache-2.0
import js from "@eslint/js";
import tseslint from "typescript-eslint";

const config = tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // The core runs in a browser, in Node and inside 6529 Desktop: no UI framework, no wallet library.
    files: ["src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["react", "react-*", "react/*"], message: "The core has no UI framework." },
            { group: ["next", "next/*"], message: "The core has no UI framework." },
            {
              group: ["wagmi", "wagmi/*", "@wagmi/*"],
              message: "Wallets are injected as EIP-1193 providers or senders.",
            },
            {
              group: ["@safe-global/*"],
              message: "Safe encoding is implemented here, against the Safe contracts.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["scripts/**/*.mjs", "examples/**/*.mjs"],
    languageOptions: {
      globals: { process: "readonly", console: "readonly", TextDecoder: "readonly", URL: "readonly" },
    },
  },
  { ignores: ["dist/**", "node_modules/**", "coverage/**"] },
);

export default config;
