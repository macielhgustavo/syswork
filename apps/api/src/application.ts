import { Platform, Activation } from "./platform";
import {Intelligence} from "./intelligence";
import {Signals} from "./signals";
import {SuppliesController} from "./supplies";
import {OperationsController} from "./operations";
import "reflect-metadata";
import { requireApiRoles } from "../../../packages/db";
import {
  Module,
  type ExceptionFilter,
  type ArgumentsHost,
  HttpException,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { createPerimeter,respondPerimeter } from "./perimeter";
import { PerimeterFault } from "../../../packages/security/perimeter-policy";
import type { Request, Response, NextFunction } from "express";
import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import { Alerts } from "./alerts";
import { Excel } from "./excel";
import { Related } from "./related";
import { Analytics } from "./analytics";
import { Settings } from "./settings";
import { Imports } from "./imports";
import { Auth } from "./auth";
import { Passkeys } from "./passkeys";
import { SecurityControls,criticalApprovalRequired,assistedRecoveryEnabled } from "./critical-controls";
import { configuredWebAuthn,criticalMfaRequired } from "./mfa-policy";
import { Catalog } from "./catalog";
import { Orders } from "./orders";
import { Reports } from "./reports";
import { Photos } from "./photos";
import { Frota } from "./frota";
import { Fault } from "./security";
import {documentCrypto} from "./document-crypto";
import { requireMfaCrypto } from "./mfa";
@Module({
  controllers: [
    Auth, Passkeys, SecurityControls, Platform, Activation,
    Catalog,
    Orders,
    Reports,
    Photos,
    Imports,
    Settings,
    Analytics,
    Related,
    Excel,
    Alerts,
    Frota,
    OperationsController,
    SuppliesController,
    Intelligence,Signals,
  ],
})
class Api {}
class Errors implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    let status = 500,
      code = "INTERNO",
      message = "Falha interna. Consulte o identificador da solicitação.",
      detail;
    if (e instanceof PerimeterFault) return respondPerimeter(res,e);
    if (e instanceof Fault) {
      ({ status, code, message, detail } = e);
    } else if (e instanceof ZodError) {
      status = 422;
      code = "ENTRADA";
      message = "Confira os campos informados.";
      detail = e.issues.map((i) => ({
        field: i.path.join("."),
        message: i.message,
      }));
    } else if (e instanceof HttpException) {
      status = e.getStatus();
      code = "HTTP";
      message =
        status === 404 ? "Rota não encontrada." : "Solicitação inválida.";
    } else if ((e as { code?: string }).code === "P0051") {
      status=409; code="FAIXA"; message="Limite de veículos ativos atingido ou assinatura indisponível.";
    } else if ((e as { code?: string }).code === "P0002") {
      status = 409;
      code = "CONFLITO";
      message = "Operação indisponível no estado atual.";
    } else if ((e as { code?: string }).code === "22023") {
      status = 422;
      code = "ENTRADA";
      message = "Confira os campos informados.";
    } else if ((e as { code?: string }).code === "23505") {
      status = 409;
      code = "DUPLICADO";
      message = "Este registro já existe.";
    } else if ((e as { code?: string }).code === "23503") {
      status = 422;
      code = "REFERENCIA";
      message = "Referência inválida ou indisponível.";
    }
    if (status === 429) res.setHeader("Retry-After","600");
    if (status === 500)
      console.error(
        JSON.stringify({
          event: "api.error",
          correlation: res.getHeader("x-request-id"),
          type: e instanceof Error ? e.name : "erro",
        }),
      );
    res.status(status).json({
      code,
      message,
      correlationId: res.getHeader("x-request-id"),
      detail,
    });
  }
}
function allowedOrigin(origin: string) {
  if (process.env.APP_ORIGIN === origin || configuredWebAuthn()?.origin===origin) return true;
  if (process.env.VERCEL !== "1") return false;
  return [
    process.env.VERCEL_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ].some((domain) => domain && origin === "https://" + domain);
}

export async function createApi() {
  criticalMfaRequired();criticalApprovalRequired();assistedRecoveryEnabled();
  await requireApiRoles();
  await requireMfaCrypto();
  documentCrypto();
  const app = await NestFactory.create(Api, {
    bodyParser: false,
    abortOnError: false,
    logger: ["error", "warn"],
  });
  const perimeter=await createPerimeter();
  app.getHttpAdapter().getInstance().disable("x-powered-by");
  app.getHttpAdapter().getInstance().set("trust proxy",perimeter.trustProxy);
  app.setGlobalPrefix("api/v1");
  app.useGlobalFilters(new Errors());
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader("x-request-id", randomUUID());
    res.setHeader("cache-control", "private, no-store");
    res.setHeader("x-content-type-options", "nosniff");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      (req.get("x-syswork-request") !== "1" ||
        (req.get("origin") && !allowedOrigin(req.get("origin")!)))
    ) {
      res.status(403).json({
        code: "ORIGEM",
        message: "Origem da solicitação inválida.",
        correlationId: res.getHeader("x-request-id"),
      });
      return;
    }
    next();
  });
  app.use(perimeter.middleware);
  return app;
}
