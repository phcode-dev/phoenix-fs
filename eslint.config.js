const js = require("@eslint/js");
const globals = require("globals");

module.exports = [
    {
        ignores: [
            "**/node_modules/**",
            "src/thirdparty/**",
            "src/**/*-min.js",
            "src/**/*.min.js",
            "test/virtualfs.js",
            "test/virtualfs-debug.js",
            "test/thirdparty/**"
        ]
    },
    js.configs.recommended,
    {
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "module",
            globals: {
                ...globals.browser,
                ...globals.commonjs,
                ...globals.es2021,
                ...globals.mocha,
                ...globals.node,
                ...globals.worker,
                chai: "readonly"
            }
        },
        rules: {
            "indent": ["error", 4],
            "linebreak-style": "off",
            "quotes": "off",
            "semi": ["error", "always"],
            "eqeqeq": ["error", "always"],
            "no-console": "off",
            // an unused error in a catch block is fine, as it was with the older eslint versions
            "no-unused-vars": ["error", {caughtErrors: "none"}]
        }
    }
];
