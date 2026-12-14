import "reflect-metadata";
import type { INestApplication, LogLevel } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import type { AppConfig } from "./config";
import type { Clock, Db } from "./db/types";

export interface CreateAppOptions {
  readonly clock?: Clock;
  readonly logger?: false | LogLevel[];
}

export async function createApp(db: Db, config: AppConfig, options: CreateAppOptions = {}): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(db, config, options.clock), {
    logger: options.logger ?? ["error", "warn", "log"],
  });
  app.setGlobalPrefix("api");
  // Перед сервисом стоит nginx консоли: настоящий адрес клиента — из X-Forwarded-For.
  app.set("trust proxy", "loopback, uniquelocal");
  await app.init();
  return app;
}
