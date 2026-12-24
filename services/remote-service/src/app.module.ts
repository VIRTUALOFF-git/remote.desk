import { type DynamicModule, Module } from "@nestjs/common";
import type { AppConfig } from "./config";
import { CoreModule } from "./core.module";
import { type Clock, type Db, systemClock } from "./db/types";
import { DeskIntegrationModule } from "./desk-integration/desk-integration.module";
import { EngineersModule } from "./engineers/engineers.module";
import { DevicesModule } from "./devices/devices.module";
import { FilePolicyModule } from "./file-policy/file-policy.module";
import { RulesModule } from "./rules/rules.module";
import { SessionsModule } from "./sessions/sessions.module";

@Module({})
export class AppModule {
  /** База и часы приходят снаружи: в работе — PostgreSQL, в тестах — PGlite. */
  static forRoot(db: Db, config: AppConfig, clock: Clock = systemClock): DynamicModule {
    return {
      module: AppModule,
      imports: [
        CoreModule.forRoot(db, config, clock),
        EngineersModule,
        DevicesModule,
        // Модули областей — по одной строке: EngineersModule, DevicesModule, SessionsModule.
        SessionsModule,
        FilePolicyModule,
        RulesModule,
        DeskIntegrationModule,
      ],
    };
  }
}
