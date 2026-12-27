import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import { API_FILES_USING_CONSOLE, ROUTES_USING_DB, VIEWS_USING_API_CLIENT } from "./eslint.boundaries.js";

// Settings and policies have one owner (F1): services/settings.ts.
const SETTINGS_FENCE = {
  selector: "Literal[value=/\\b(mail_account_settings|calendar_settings|device_settings|setting_policies)\\b/]:not(TSLiteralType > Literal), TemplateElement[value.raw=/\\b(mail_account_settings|calendar_settings|device_settings|setting_policies)\\b/]",
  message: "Read and write settings and policies through services/settings.ts.",
};
// Devices have one owner (F5): services/devices.ts. The fence finds SQL that
// names the table; per-device behaviour asks that service.
const DEVICES_FENCE = {
  selector: "Literal[value=/\\b(FROM|JOIN|INTO|UPDATE|TABLE)\\s+devices\\b/i]:not(TSLiteralType > Literal), TemplateElement[value.raw=/\\b(FROM|JOIN|INTO|UPDATE|TABLE)\\s+devices\\b/i]",
  message: "Read and write devices through services/devices.ts.",
};
// SQL that names a table, for the fences below.
const sqlNaming = tables => {
  const pattern = `\\b(FROM|JOIN|INTO|UPDATE|TABLE)\\s+(${tables})\\b`;
  return `Literal[value=/${pattern}/i]:not(TSLiteralType > Literal), TemplateElement[value.raw=/${pattern}/i]`;
};
// The organisation's groups and members (F3): services/groups.ts; who may
// do what with them is services/access.ts's answer.
const GROUPS_FENCE = { selector: sqlNaming("org_groups|org_group_members"), message: "Read and write groups through services/groups.ts." };
// Setup links and sign-in attempt budgets are credentials and limits with
// one owner each.
const INVITES_FENCE = { selector: sqlNaming("invites"), message: "Read and write setup links through services/invites.ts." };
const LOGIN_ATTEMPTS_FENCE = { selector: sqlNaming("login_attempts"), message: "Read and write sign-in attempt budgets through security/login-limits.ts." };
// Grants to shared resources (F4): services/access.ts alone decides and writes them.
const GRANTS_FENCE = { selector: sqlNaming("grants"), message: "Read and write grants through services/access.ts." };
// Schema and recovery code name the tables to create, archive and restore them.
const SCHEMA_FILES = ["api/src/services/database.ts", "api/src/services/data-inventory.ts", "api/src/services/devices-migration.ts", "api/src/services/organisation-migration.ts", "api/src/services/shared-contacts-migration.ts"];
// Each fence with the files that own its tables. An instance restore clears
// installation state of several owners.
const FENCES = [
  { fence: SETTINGS_FENCE, owners: ["api/src/services/settings.ts", "api/src/services/personal-backups-migration.ts"] },
  { fence: DEVICES_FENCE, owners: ["api/src/services/devices.ts", "api/src/services/instance-restore.ts"] },
  // settings.ts reads memberships to resolve a person's group policies in one query; writes stay in groups.ts.
  { fence: GROUPS_FENCE, owners: ["api/src/services/groups.ts", "api/src/services/settings.ts"] },
  { fence: INVITES_FENCE, owners: ["api/src/services/invites.ts", "api/src/services/instance-restore.ts"] },
  { fence: LOGIN_ATTEMPTS_FENCE, owners: ["api/src/security/login-limits.ts", "api/src/services/instance-restore.ts"] },
  { fence: GRANTS_FENCE, owners: ["api/src/services/access.ts"] },
];
const FENCE_OWNERS = [...new Set(FENCES.flatMap(({ owners }) => owners))];

export default tseslint.config(
  { ignores: ["dist", "api/dist", ".worker-dist", "src/lib/chat/mls-module", "tools/ui-regression/.build", "tools/ui-regression/.browsers", "tools/ui-regression/report", "tools/ui-regression/test-results"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["workers/**/*.ts"],
    languageOptions: { ecmaVersion: 2022, globals: globals.serviceworker },
    rules: {
      "@typescript-eslint/no-unused-vars": "off",
      // Classic workers: an import or export would make tsc emit a module they cannot load.
      "no-restricted-syntax": ["error", ...["ImportDeclaration", "ImportExpression", "ExportNamedDeclaration", "ExportDefaultDeclaration", "ExportAllDeclaration"].map(selector => ({ selector, message: "Workers are classic scripts: no import or export." }))],
    },
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["src/**/*.{ts,tsx}", "*.ts"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      // The two hook rules; the plugin's React Compiler rules are not adopted.
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["api/**/*.{ts,cts}"],
    languageOptions: { ecmaVersion: 2022, globals: globals.node },
    rules: {
      "@typescript-eslint/no-unused-vars": "off",
      // Modules loaded on first use (import cycles, require.cache swaps in tests)
      // and the `import x = require()` of `export =` route tables.
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  // Settings and policies (F1), devices (F5), groups (F3), setup links and
  // sign-in attempts have one owner each. One rule takes one list per file,
  // so each file gets the fences it keeps: every other file all of them, an
  // owner all but its own, the schema files none.
  {
    files: ["api/src/**/*.ts"],
    ignores: [...SCHEMA_FILES, ...FENCE_OWNERS],
    rules: { "no-restricted-syntax": ["error", ...FENCES.map(({ fence }) => fence)] },
  },
  ...FENCE_OWNERS.map(file => ({
    files: [file],
    rules: { "no-restricted-syntax": ["error", ...FENCES.filter(({ owners }) => !owners.includes(file)).map(({ fence }) => fence)] },
  })),
  // The device boundary (F8): only src/lib/platform.ts knows whether the page
  // runs in a browser or in the Android app, and how to reach the app.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/platform.ts", "src/test/**"],
    rules: {
      "no-restricted-syntax": ["error", ...[
        "MemberExpression[property.name='userAgent'][object.name='navigator']",
        "MemberExpression[property.name='userAgent'][object.property.name='navigator']",
        "Identifier[name='UniHubAndroid']",
        "Literal[value=/UniHubAndroid/]",
        "Literal[regex.pattern=/UniHubAndroid/]",
        "TemplateElement[value.raw=/UniHubAndroid/]",
        "CallExpression[callee.name='appBridgeLevel']",
      ].map(selector => ({ selector, message: "Ask src/lib/platform.ts: it alone reads the user agent and talks to the Android app." })), {
        selector: "Literal[regex.pattern=/\\(\\?<[=!]/]",
        message: "Safari before 16.4 cannot compile a lookbehind and refuses the whole file; build the pattern at run time or do without.",
      }],
    },
  },
  // Layering (docs/ARCHITECTURE.md, Layering). Existing exceptions are listed
  // in eslint.boundaries.js and only shrink.
  {
    files: ["api/src/routes/**/*.ts"],
    ignores: ROUTES_USING_DB.files,
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "../state", message: "Routes reach the database through a service in api/src/services/." }] }],
    },
  },
  {
    files: ["api/src/routes/**/*.ts"],
    rules: {
      "no-restricted-syntax": ["error", {
        selector: "CallExpression[callee.property.name='split'] > MemberExpression.callee > MemberExpression.object[property.name='url']",
        message: "Read path parameters from req.params; the boundary matched the route.",
      }, {
        selector: "CallExpression[callee.property.name='split'] > MemberExpression.callee > TSNonNullExpression.object > MemberExpression.expression[property.name='url']",
        message: "Read path parameters from req.params; the boundary matched the route.",
      }, SETTINGS_FENCE, DEVICES_FENCE],
    },
  },
  {
    files: ["api/src/**/*.ts"],
    ignores: ["api/src/log.ts", ...API_FILES_USING_CONSOLE.files],
    rules: { "no-console": "error" },
  },
  {
    files: ["api/src/security/**/*.ts", "api/src/http/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{
        group: ["../services", "../services/*", "../routes", "../routes/*"],
        message: "security/ and http/ are leaf layers: they do not import services or routes.",
      }] }],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/**", "src/test/**", "src/contexts/AuthContext.tsx", "src/utils/service-worker.ts", ...VIEWS_USING_API_CLIENT.files],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{
        regex: "(^@/lib/api$)|(/lib/api$)",
        message: "Call the API through a feature module in src/lib/ (calendar-api.ts, mail-api.ts, ...).",
      }] }],
    },
  },
  {
    // Cleanup hooks and provider doubles read setup variables before the test
    // assigns them; a const there would throw if setup fails first.
    files: ["api/tests/**/*.cts"],
    rules: { "prefer-const": ["error", { ignoreReadBeforeAssign: true }] },
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["*.mts", "scripts/**/*.mts"],
    languageOptions: { ecmaVersion: 2022, globals: globals.node },
    rules: { "@typescript-eslint/no-unused-vars": "off" },
  },
  {
    // Node strips types from these scripts and tests but does not turn ES
    // modules into CommonJS, so a value import or export fails at run time even
    // though tsc accepts it. Type-only imports and exports are erased and stay
    // allowed. api/tsconfig.tests.json cannot enforce erasable syntax itself:
    // the tests' typed requires pull in API source that tsc compiles.
    files: ["api/scripts/*.cts", "api/tests/**/*.cts"],
    rules: {
      "no-restricted-syntax": ["error", {
        selector: "Program > :matches(ImportDeclaration[importKind!='type'], ExportNamedDeclaration[exportKind!='type']:not([declaration.declare=true]), ExportDefaultDeclaration, ExportAllDeclaration[exportKind!='type'])",
        message: "Scripts run as CommonJS: use `require('x') as typeof import('x')`, `import type` and `module.exports`.",
      }, {
        selector: "TSEnumDeclaration:not([declare=true]), TSModuleDeclaration:not([declare=true]), TSParameterProperty, TSImportEqualsDeclaration[importKind!='type'], TSExportAssignment",
        message: "Node only strips erasable TypeScript: no enums, namespaces, parameter properties, `import x = require()` or `export =`.",
      }],
    },
  },
  // Rules eslint 10 added to its recommended set; adopting them changes production code, so not in the upgrade.
  { rules: { "no-useless-assignment": "off", "preserve-caught-error": "off" } },
);
