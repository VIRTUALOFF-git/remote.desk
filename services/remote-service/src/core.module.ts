import { type DynamicModule, Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { AuthController } from "./auth/auth.controller";
import { AuthGuard } from "./auth/auth.guard";
import { AuthService } from "./auth/auth.service";
import { DeskLoginService } from "./auth/desk-login.service";
import { LoginLimiter } from "./auth/login-limiter";
import { ApiExceptionFilter } from "./common/api-exception.filter";
import { APP_CONFIG, type AppConfig } from "./config";
import { CLOCK, type Clock, DB, type Db, systemClock } from "./db/types";
import { HealthController } from "./health.controller";

/**
 * Общая основа сервиса, глобальная: модули областей получают DB, CLOCK, APP_CONFIG,
 * LoginLimiter и AuthService без импорта CoreModule. Страж входа и фильтр ошибок
 * действуют на все маршруты приложения.
 */
@Module({})
export class CoreModule {
  /** База и часы приходят снаружи: в работе — PostgreSQL, в тестах — PGlite. */
  static forRoot(db: Db, config: AppConfig, clock: Clock = systemClock): DynamicModule {
    return {
      module: CoreModule,
      global: true,
      controllers: [HealthController, AuthController],
      // useFactory, а не useValue: Nest строит ключ модуля, сериализуя его описание,
      // и на объекте базы (PGlite, пул pg) падает. Тело функции в ключ попадает только текстом.
      providers: [
        { provide: DB, useFactory: () => db },
        { provide: APP_CONFIG, useFactory: () => config },
        { provide: CLOCK, useFactory: () => clock },
        { provide: LoginLimiter, useFactory: () => new LoginLimiter(() => clock.now().getTime()) },
        AuthService,
        DeskLoginService,
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
      exports: [DB, APP_CONFIG, CLOCK, LoginLimiter, AuthService],
    };
  }
}
