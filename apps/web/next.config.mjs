import path from "node:path";
export default {
  poweredByHeader: false,
  devIndicators: false,
  outputFileTracingRoot: path.resolve(import.meta.dirname, "../.."),
  transpilePackages: [
    "@syswork/api",
    "@syswork/worker",
    "@syswork/db",
    "@syswork/domain",
    "@syswork/contracts",
  ],
  serverExternalPackages: [
    "@nestjs/common",
    "@nestjs/core",
    "@nestjs/platform-express",
    "@prisma/client",
    "@prisma/adapter-pg",
    "pg",
    "pdfkit",
    "sharp",
  ],
  outputFileTracingIncludes: {
    "/api/v1/**": [
      "../../node_modules/pdfkit/js/data/**/*",
      "../../node_modules/.prisma/client/**/*",
    ],
  },
  experimental: { cpus: 2 },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline'" +
              (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "") +
              "; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'" +
              (process.env.NODE_ENV === "development" ? " ws:" : "") +
              "; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
          },
        ],
      },
    ];
  },
};
