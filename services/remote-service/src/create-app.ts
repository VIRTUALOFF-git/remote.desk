import "reflect-metadata";
import type { INestApplication, LogLevel } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import type { AppConfig } from "./config";
import { BODY_LIMIT, bodyErrorHandler, requireJsonBody } from "./common/body-guards";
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
  app.useBodyParser("json", { limit: BODY_LIMIT });
  app.use(bodyErrorHandler);
  app.setGlobalPrefix("api");
  // Перед сервисом стоит nginx консоли: настоящий адрес клиента — из X-Forwarded-For.
  app.set("trust proxy", "loopback, uniquelocal");
  await app.init();
  return app;
}
