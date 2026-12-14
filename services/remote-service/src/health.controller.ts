import { Controller, Get, Inject } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Public } from "./auth/decorators";
import { ok } from "./common/api";
import { DB, type Db } from "./db/types";

@Controller("health")
export class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Для проверки контейнера: сервис жив и база отвечает. */
  @Public()
  @Get()
  async check() {
    await this.db.execute(sql`select 1`);
    return ok({ status: "ok" });
  }
}
