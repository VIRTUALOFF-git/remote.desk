import { Module } from "@nestjs/common";
import { DevicesController, OrganizationsController } from "./devices.controller";
import { DevicesService } from "./devices.service";
import { OrganizationsService } from "./organizations.service";

/** Организации, группы и устройства. DB, CLOCK и страж прав приходят из глобального CoreModule. */
@Module({
  controllers: [OrganizationsController, DevicesController],
  providers: [OrganizationsService, DevicesService],
  exports: [DevicesService],
})
export class DevicesModule {}
