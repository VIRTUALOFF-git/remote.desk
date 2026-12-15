import { Module } from "@nestjs/common";
import { LoginLimiter } from "../auth/login-limiter";
import { APP_CONFIG, type AppConfig, enginePass } from "../config";
import { CLOCK, type Clock, DB, type Db } from "../db/types";
import { ENGINE_PASS_ISSUER, EnginePassClient, type EnginePassIssuer } from "../devices/engine-sync/engine-pass-client";
import { JournalController } from "../journal/journal.controller";
import { QuickCodesController } from "../quick-codes/quick-codes.controller";
import {
  QuickCodesService,
  REDEEM_GLOBAL_MAX_ATTEMPTS,
  REDEEM_MAX_ATTEMPTS,
  REDEEM_WINDOW_MS,
} from "../quick-codes/quick-codes.service";
import { SessionAutoCloser } from "./auto-closer";
import { DirectConnectController } from "./direct-connect.controller";
import {
  DIRECT_PASS_LIMIT,
  DIRECT_PASS_LIMITER,
  DIRECT_PASS_WINDOW_MS,
  DirectConnectService,
} from "./direct-connect.service";
import { SessionsController } from "./sessions.controller";
import { SessionsService } from "./sessions.service";

/**
 * Сеансы, прямое подключение к привязанным ПК (`POST /devices/:id/connect`),
 * коды быстрого подключения, чтение журнала. DB, CLOCK, APP_CONFIG — из CoreModule.
 */
@Module({
  controllers: [SessionsController, QuickCodesController, JournalController, DirectConnectController],
  providers: [
    SessionsService,
    SessionAutoCloser,
    {
      provide: ENGINE_PASS_ISSUER,
      // Нет адреса или служебного ключа — прямое подключение выключено (null → 503).
      useFactory: (config: AppConfig) => {
        const engine = enginePass(config);
        return engine === null ? null : new EnginePassClient(engine);
      },
      inject: [APP_CONFIG],
    },
    {
      provide: DIRECT_PASS_LIMITER,
      useFactory: (clock: Clock) => new LoginLimiter(() => clock.now().getTime(), DIRECT_PASS_LIMIT, DIRECT_PASS_WINDOW_MS),
      inject: [CLOCK],
    },
    {
      provide: DirectConnectService,
      useFactory: (db: Db, clock: Clock, sessions: SessionsService, issuer: EnginePassIssuer | null, limiter: LoginLimiter) =>
        new DirectConnectService(db, clock, sessions, issuer, limiter),
      inject: [DB, CLOCK, SessionsService, ENGINE_PASS_ISSUER, DIRECT_PASS_LIMITER],
    },
    {
      provide: QuickCodesService,
      // Свои ограничители попыток ввода кода — отдельно от ограничителя входа.
      useFactory: (db: Db, clock: Clock, config: AppConfig) => {
        const now = () => clock.now().getTime();
        return new QuickCodesService(db, clock, config.QUICK_CODE_SECRET, {
          perIp: new LoginLimiter(now, REDEEM_MAX_ATTEMPTS, REDEEM_WINDOW_MS),
          global: new LoginLimiter(now, REDEEM_GLOBAL_MAX_ATTEMPTS, REDEEM_WINDOW_MS),
        });
      },
      inject: [DB, CLOCK, APP_CONFIG],
    },
  ],
})
export class SessionsModule {}
