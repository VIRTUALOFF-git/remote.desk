import { Module } from "@nestjs/common";
import { LoginLimiter } from "../auth/login-limiter";
import { APP_CONFIG, type AppConfig } from "../config";
import { CLOCK, type Clock, DB, type Db } from "../db/types";
import { JournalController } from "../journal/journal.controller";
import { QuickCodesController } from "../quick-codes/quick-codes.controller";
import { QuickCodesService, REDEEM_MAX_ATTEMPTS, REDEEM_WINDOW_MS } from "../quick-codes/quick-codes.service";
import { SessionAutoCloser } from "./auto-closer";
import { SessionsController } from "./sessions.controller";
import { SessionsService } from "./sessions.service";

/** Сеансы, коды быстрого подключения, чтение журнала. DB, CLOCK, APP_CONFIG — из CoreModule. */
@Module({
  controllers: [SessionsController, QuickCodesController, JournalController],
  providers: [
    SessionsService,
    SessionAutoCloser,
    {
      provide: QuickCodesService,
      // Свой ограничитель попыток ввода кода — отдельно от ограничителя входа.
      useFactory: (db: Db, clock: Clock, config: AppConfig) =>
        new QuickCodesService(
          db,
          clock,
          config.QUICK_CODE_SECRET,
          new LoginLimiter(() => clock.now().getTime(), REDEEM_MAX_ATTEMPTS, REDEEM_WINDOW_MS),
        ),
      inject: [DB, CLOCK, APP_CONFIG],
    },
  ],
})
export class SessionsModule {}
