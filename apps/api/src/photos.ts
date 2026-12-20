import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { uuid } from "../../../packages/contracts";
import { order } from "./orders";
import { audit, digest, requireThat, scoped, sessionHash } from "./security";
const signingKey = z
  .string()
  .regex(
    /^[0-9a-f]{64}$/,
    "PHOTO_SIGNING_KEY deve conter 32 bytes hexadecimais.",
  )
  .parse(process.env.PHOTO_SIGNING_KEY);
const signature = (req: Request, id: string, until: number) =>
  createHmac("sha256", signingKey)
    .update(sessionHash(req) + "/" + id + "/" + until)
    .digest("hex");
@Controller()
export class Photos {
  @Post("orders/:id/photos") async upload(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const v = z
      .strictObject({ id: uuid, data: z.string().min(16).max(5600000) })
      .parse(raw);
    return scoped(req, async (db, a) => {
      const o = await order(db, a, id, true);
      requireThat(a.role !== "financeiro", 403, "Sem permissão para anexar.");
      const bytes = Buffer.from(v.data, "base64");
      requireThat(bytes.length <= 4194304, 422, "A foto deve ter até 4 MiB.");
      const hash = digest(bytes);
      const previous = (
        await db.query(
          "select digest,order_id,actor from attachments where id=$1",
          [v.id],
        )
      ).rows[0];
      if (previous) {
        requireThat(
          previous.digest === hash &&
            previous.order_id === id &&
            previous.actor === a.actor,
          409,
          "Foto divergente.",
        );
        return { id: v.id };
      }
      requireThat(
        !["concluida", "cancelada"].includes(o.status),
        422,
        "Esta OS está encerrada.",
      );
      requireThat(
        (
          await db.query(
            "select count(*)::int n from attachments where order_id=$1",
            [id],
          )
        ).rows[0].n < 8,
        422,
        "Limite de oito fotos por OS.",
      );
      let safe: Buffer;
      try {
        const img = sharp(bytes, { limitInputPixels: 16000000 });
        const meta = await img.metadata();
        if (!["png", "jpeg", "webp"].includes(meta.format || "")) throw Error();
        safe = await img
          .rotate()
          .resize({
            width: 1800,
            height: 1800,
            fit: "inside",
            withoutEnlargement: true,
          })
          .jpeg({ quality: 80 })
          .toBuffer();
      } catch {
        throw new ErrorPhoto();
      }
      await db.query(
        "insert into attachments(id,order_id,actor,digest,bytes) values($1,$2,$3,$4,$5)",
        [v.id, id, a.actor, hash, safe],
      );
      await audit(db, a, "foto.anexada", id);
      return { id: v.id };
    });
  }
  @Get("orders/:id/photos/:photo/link") async link(
    @Req() req: Request,
    @Param("id") id: string,
    @Param("photo") photo: string,
  ) {
    uuid.parse(photo);
    return scoped(req, async (db, a) => {
      await order(db, a, id);
      requireThat(
        (
          await db.query(
            "select id from attachments where id=$1 and order_id=$2 and redacted_at is null and octet_length(bytes)>0",
            [photo, id],
          )
        ).rowCount,
        404,
        "Foto não encontrada.",
      );
      const ttl = Number(process.env.ATTACHMENT_LINK_TTL_SECONDS || 60);
      const until =
        Date.now() +
        1000 * (Number.isFinite(ttl) ? Math.max(1, Math.min(60, ttl)) : 60);
      return {
        url:
          "/api/v1/orders/" +
          id +
          "/photos/" +
          photo +
          "?until=" +
          until +
          "&sig=" +
          signature(req, photo, until),
      };
    });
  }
  @Get("orders/:id/photos/:photo") async get(
    @Req() req: Request,
    @Param("id") id: string,
    @Param("photo") photo: string,
    @Query() raw: unknown,
    @Res() res: Response,
  ) {
    uuid.parse(photo);
    const v = z
      .strictObject({
        until: z.coerce.number().int(),
        sig: z.string().regex(/^[0-9a-f]{64}$/),
      })
      .parse(raw);
    const bytes = await scoped(req, async (db, a) => {
      await order(db, a, id);
      requireThat(
        v.until >= Date.now() &&
          timingSafeEqual(
            Buffer.from(v.sig),
            Buffer.from(signature(req, photo, v.until)),
          ),
        403,
        "Link expirado ou inválido.",
      );
      const p = (
        await db.query(
          "select bytes from attachments where id=$1 and order_id=$2 and redacted_at is null and octet_length(bytes)>0",
          [photo, id],
        )
      ).rows[0];
      requireThat(p, 404, "Foto não encontrada.");
      return p.bytes as Buffer;
    });
    res.type("image/jpeg").send(bytes);
  }
}
import { Fault } from "./security";
class ErrorPhoto extends Fault {
  constructor() {
    super(
      422,
      "FOTO",
      "Selecione uma imagem JPEG, PNG ou WebP válida, de até 16 megapixels.",
    );
  }
}
