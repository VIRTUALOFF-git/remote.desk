import { Module } from "@nestjs/common";
import { APP_CONFIG, type AppConfig, engineAdmin } from "../config";
import { CmdbService } from "./cmdb.service";
import { DevicesController, OrganizationsController } from "./devices.controller";
import { DevicesService } from "./devices.service";
import { EngineClient } from "./engine-sync/engine-client";
import { ENGINE_DEVICE_SOURCE, EngineSyncService } from "./engine-sync/engine-sync";
import { OrganizationsService } from "./organizations.service";

/** Организации, группы и устройства. DB, CLOCK и страж прав приходят из глобального CoreModule. */
@Module({
  controllers: [OrganizationsController, DevicesController],
  providers: [
    OrganizationsService,
    DevicesService,
    CmdbService,
    {
      provide: ENGINE_DEVICE_SOURCE,
      inject: [APP_CONFIG],
      // Нет адреса или учётки служебного API — синхронизация выключена (null).
      useFactory: (config: AppConfig) => {
        const engine = engineAdmin(config);
        return engine === null ? null : new EngineClient(engine);
      },
    },
    EngineSyncService,
  ],
  exports: [DevicesService],
})
export class DevicesModule {}
