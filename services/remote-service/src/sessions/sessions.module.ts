import { Module } from "@nestjs/common";
import { SessionAutoCloser } from "./auto-closer";
import { SessionsController } from "./sessions.controller";
import { SessionsService } from "./sessions.service";

/** Сеансы, коды быстрого подключения, чтение журнала. DB, CLOCK, APP_CONFIG — из CoreModule. */
@Module({
  controllers: [SessionsController],
  providers: [SessionsService, SessionAutoCloser],
})
export class SessionsModule {}
