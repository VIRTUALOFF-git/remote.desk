import { Module } from "@nestjs/common";
import { DeskCmdbService } from "./desk-cmdb.service";
import { DeskIntegrationController } from "./desk-integration.controller";
import { DeskKeyGuard, deskKeyLimiterProvider } from "./desk-key.guard";
import { DeskSyncService } from "./desk-sync.service";
import { IntegrationController } from "./integration.controller";
import { IntegrationService } from "./integration.service";

/** Связка с Service Desk. DB, CLOCK, APP_CONFIG и страж входа приходят из глобального CoreModule. */
@Module({
  controllers: [DeskIntegrationController, IntegrationController],
  providers: [DeskSyncService, DeskCmdbService, IntegrationService, DeskKeyGuard, deskKeyLimiterProvider],
})
export class DeskIntegrationModule {}
