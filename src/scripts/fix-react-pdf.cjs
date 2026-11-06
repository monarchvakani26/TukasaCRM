const fs = require("fs");
const path = require("path");

const hyphenatePkgPath = path.resolve(
  __dirname,
  "../../node_modules/@react-pdf/hyphenate/package.json"
);

if (fs.existsSync(hyphenatePkgPath)) {
  try {
    const pkg = JSON.parse(fs.readFileSync(hyphenatePkgPath, "utf8"));
    if (pkg.exports && pkg.exports["./*"] && !pkg.exports["./*"].default) {
      pkg.exports = {
        ".": {
          types: "./lib/index.d.ts",
          import: "./lib/index.js",
          default: "./lib/index.js",
        },
        "./*": {
          types: "./lib/*.d.ts",
          import: "./lib/*.js",
          default: "./lib/*.js",
        },
      };
      fs.writeFileSync(hyphenatePkgPath, JSON.stringify(pkg, null, 2));
      console.log("Patched @react-pdf/hyphenate package.json for Node.js CJS/ESM compatibility.");
    }
  } catch (err) {
    console.warn("Could not patch @react-pdf/hyphenate:", err.message);
  }
}

