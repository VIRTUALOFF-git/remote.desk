import { Module } from "@nestjs/common";
import { APP_CONFIG, type AppConfig, engineAdmin, enginePass } from "../config";
import { CLOCK, type Clock, DB, type Db } from "../db/types";
import { ServerStatusService } from "../servers/server-status.service";
import { ServersController } from "../servers/servers.controller";
import { RulesController } from "./rules.controller";
import { RulesService } from "./rules.service";

/** Данные раздела «Настройки»: правила по клиентам, таблица прав, состояние серверов. */
@Module({
  controllers: [RulesController, ServersController],
  providers: [
    RulesService,
    {
      provide: ServerStatusService,
      inject: [DB, CLOCK, APP_CONFIG],
      // Адрес без ключа и учётки ничего не даёт — это тоже «не настроен».
      useFactory: (db: Db, clock: Clock, config: AppConfig) =>
        new ServerStatusService(db, clock, (enginePass(config) ?? engineAdmin(config))?.url ?? null),
    },
  ],
})
export class RulesModule {}
