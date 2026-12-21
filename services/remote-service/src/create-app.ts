import "reflect-metadata";
import type { INestApplication, LogLevel } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { json } from "express";
import { AppModule } from "./app.module";
import type { AppConfig } from "./config";
import {
  BODY_LIMIT,
  bodyErrorHandler,
  DESK_CMDB_BODY_LIMIT,
  DESK_CMDB_PATH,
  DESK_ROSTER_BODY_LIMIT,
  DESK_ROSTER_PATH,
  DESK_SNAPSHOT_BODY_LIMIT,
  DESK_SNAPSHOT_PATH,
  requireJsonBody,
} from "./common/body-guards";
import type { Clock, Db } from "./db/types";

export interface CreateAppOptions {
  readonly clock?: Clock;
  readonly logger?: false | LogLevel[];
}

export async function createApp(db: Db, config: AppConfig, options: CreateAppOptions = {}): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(db, config, options.clock), {
    logger: options.logger ?? ["error", "warn", "log"],
    // Тело разбираем сами: только JSON, не больше BODY_LIMIT, ошибки — в формате API.
    bodyParser: false,
  });
  app.disable("x-powered-by");
  app.use(requireJsonBody);
  // Полные списки из деска (клиенты, сотрудники, карточки оборудования) — свой, больший лимит. Разобранное тело общий
  // разборщик дальше не трогает; остальным маршрутам (и остальному разделу деска) — BODY_LIMIT.
  app.use(DESK_SNAPSHOT_PATH, json({ limit: DESK_SNAPSHOT_BODY_LIMIT }));
  app.use(DESK_ROSTER_PATH, json({ limit: DESK_ROSTER_BODY_LIMIT }));
  app.use(DESK_CMDB_PATH, json({ limit: DESK_CMDB_BODY_LIMIT }));
  app.useBodyParser("json", { limit: BODY_LIMIT });
  app.use(bodyErrorHandler);
  app.setGlobalPrefix("api");
  // Перед сервисом стоит nginx консоли: настоящий адрес клиента — из X-Forwarded-For.
  app.set("trust proxy", "loopback, uniquelocal");
  await app.init();
  return app;
}
