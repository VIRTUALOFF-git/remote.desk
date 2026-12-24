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
import { FilePolicyService } from "../file-policy/file-policy.service";
import { ConsentWatcher, ENGINE_PASS_STATE_READER } from "./consent-watcher";
import { DirectConnectController } from "./direct-connect.controller";
import {
  DIRECT_PAIR_LIMIT,
  DIRECT_PAIR_WINDOW_MS,
  DIRECT_PASS_LIMIT,
  DIRECT_PASS_LIMITERS,
  DIRECT_PASS_WINDOW_MS,
  DirectConnectService,
  type DirectPassLimiters,
} from "./direct-connect.service";
import { ENGINE_INTERRUPT_SOURCE, InterruptWatcher } from "./interrupt-watcher";
import { SessionTicketService } from "./session-ticket.service";
import { SessionsController } from "./sessions.controller";
import { SessionsService } from "./sessions.service";

/**
 * Сеансы, прямое подключение к привязанным ПК (`POST /devices/:id/connect`),
 * проверка итогов согласия пользователя ПК, коды быстрого подключения, чтение журнала. DB, CLOCK, APP_CONFIG — из CoreModule.
 */
@Module({
  controllers: [SessionsController, QuickCodesController, JournalController, DirectConnectController],
  providers: [
    SessionsService,
    SessionTicketService,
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
      provide: ENGINE_PASS_STATE_READER,
      // Тот же адрес и ключ, что у выдачи пропусков; нет их — проверка согласия выключена (null).
      useFactory: (config: AppConfig) => {
        const engine = enginePass(config);
        return engine === null ? null : new EnginePassClient(engine);
      },
      inject: [APP_CONFIG],
    },
    ConsentWatcher,
    {
      provide: ENGINE_INTERRUPT_SOURCE,
      useFactory: (config: AppConfig) => {
        const engine = enginePass(config);
        return engine === null ? null : new EnginePassClient(engine);
      },
      inject: [APP_CONFIG],
    },
    InterruptWatcher,
    {
      provide: DIRECT_PASS_LIMITERS,
      useFactory: (clock: Clock): DirectPassLimiters => {
        const now = () => clock.now().getTime();
        return {
          perEngineer: new LoginLimiter(now, DIRECT_PASS_LIMIT, DIRECT_PASS_WINDOW_MS),
          perDevice: new LoginLimiter(now, DIRECT_PAIR_LIMIT, DIRECT_PAIR_WINDOW_MS),
        };
      },
      inject: [CLOCK],
    },
    {
      provide: DirectConnectService,
      useFactory: (db: Db, clock: Clock, sessions: SessionsService, issuer: EnginePassIssuer | null, limiters: DirectPassLimiters, files: FilePolicyService) =>
        new DirectConnectService(db, clock, sessions, issuer, limiters, () => files.sync()),
      inject: [DB, CLOCK, SessionsService, ENGINE_PASS_ISSUER, DIRECT_PASS_LIMITERS, FilePolicyService],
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
