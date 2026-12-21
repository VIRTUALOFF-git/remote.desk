import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common";
import { z } from "zod";
import type { CurrentEngineer as Engineer } from "../auth/auth.service";
import { type AuthedRequest, CurrentEngineer, Requires } from "../auth/decorators";
import { can } from "../auth/roles";
import { ok, ZodPipe } from "../common/api";
import { CONSENT_OVERRIDES } from "../db/schema";
import { CmdbService } from "./cmdb.service";
import { DevicesService } from "./devices.service";
import { type Actor, OrganizationsService } from "./organizations.service";

const NAME_MAX = 200;
const name = z.string().trim().min(1, "не может быть пустым").max(NAME_MAX);
const id = z.string().uuid("неверный идентификатор");
const kind = z.enum(["workstation", "server"]);
const notEmpty = (value: object) => Object.values(value).some((field) => field !== undefined);
const NOTHING_TO_CHANGE = "нечего менять";

const idPipe = new ZodPipe(id);
const nameBody = z.object({ name });

const organizationPatch = z
  .object({
    name: name.optional(),
    archived: z.boolean().optional(),
    consentMode: z.enum(["always", "unattended-servers"]).optional(),
    askConsent: z.boolean().optional(),
  })
  .refine(notEmpty, NOTHING_TO_CHANGE);

const deviceQuery = z.object({
  organizationId: id.optional(),
  unassigned: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true")),
  q: z.string().trim().max(NAME_MAX).optional(),
});

const deviceCreate = z.object({
  engineId: z.string().trim().min(1, "не может быть пустым").max(64),
  name,
  organizationId: id,
  groupId: id.nullable().optional(),
  kind: kind.optional(),
});

const devicePatch = z
  .object({
    name: name.optional(),
    organizationId: id.nullable().optional(),
    groupId: id.nullable().optional(),
    kind: kind.optional(),
    consentOverride: z.enum(CONSENT_OVERRIDES).optional(),
  })
  .refine(notEmpty, NOTHING_TO_CHANGE);

const cmdbBody = z.object({ cmdbItemId: id.nullable() });

/** Настройки согласия — политика безопасности: менять может только администратор. */
function requirePolicies(engineer: Engineer, touchesPolicy: boolean): void {
  if (touchesPolicy && !can(engineer.role, "manage-policies")) throw new ForbiddenException("Недостаточно прав");
}

const actorOf = (engineer: Engineer, request: AuthedRequest): Actor => ({ engineerId: engineer.id, ip: request.ip ?? null });

@Controller()
export class OrganizationsController {
  constructor(
    @Inject(OrganizationsService) private readonly organizations: OrganizationsService,
    @Inject(CmdbService) private readonly cmdb: CmdbService,
  ) {}

  @Get("organizations")
  @Requires("view")
  async list() {
    return ok(await this.organizations.list());
  }

  @Post("organizations")
  @Requires("manage-devices")
  async create(
    @Body(new ZodPipe(nameBody)) body: z.infer<typeof nameBody>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.organizations.create(body.name, actorOf(engineer, request)));
  }

  @Patch("organizations/:id")
  @Requires("manage-devices")
  async update(
    @Param("id", idPipe) orgId: string,
    @Body(new ZodPipe(organizationPatch)) body: z.infer<typeof organizationPatch>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    requirePolicies(engineer, body.consentMode !== undefined || body.askConsent !== undefined);
    return ok(await this.organizations.update(orgId, body, actorOf(engineer, request)));
  }

  @Delete("organizations/:id")
  @Requires("manage-devices")
  async remove(@Param("id", idPipe) orgId: string, @CurrentEngineer() engineer: Engineer, @Req() request: AuthedRequest) {
    return ok(await this.organizations.remove(orgId, actorOf(engineer, request)));
  }

  @Get("organizations/:id/groups")
  @Requires("view")
  async groups(@Param("id", idPipe) orgId: string) {
    return ok(await this.organizations.listGroups(orgId));
  }

  /** Карточки оборудования клиента из деска — для окна «Привязать» в карточке ПК. */
  @Get("organizations/:id/cmdb-items")
  @Requires("view")
  async cmdbItems(@Param("id", idPipe) orgId: string) {
    return ok(await this.cmdb.listForOrganization(orgId));
  }

  @Post("organizations/:id/groups")
  @Requires("manage-devices")
  async createGroup(
    @Param("id", idPipe) orgId: string,
    @Body(new ZodPipe(nameBody)) body: z.infer<typeof nameBody>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.organizations.createGroup(orgId, body.name, actorOf(engineer, request)));
  }

  @Patch("groups/:id")
  @Requires("manage-devices")
  async renameGroup(
    @Param("id", idPipe) groupId: string,
    @Body(new ZodPipe(nameBody)) body: z.infer<typeof nameBody>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.organizations.renameGroup(groupId, body.name, actorOf(engineer, request)));
  }
}

@Controller("devices")
export class DevicesController {
  constructor(
    @Inject(DevicesService) private readonly devices: DevicesService,
    @Inject(CmdbService) private readonly cmdb: CmdbService,
  ) {}

  @Get()
  @Requires("view")
  async list(@Query(new ZodPipe(deviceQuery)) query: z.infer<typeof deviceQuery>) {
    return ok(await this.devices.list(query));
  }

  @Get(":id")
  @Requires("view")
  async get(@Param("id", idPipe) deviceId: string) {
    return ok(await this.devices.get(deviceId));
  }

  @Post()
  @HttpCode(201)
  @Requires("manage-devices")
  async create(
    @Body(new ZodPipe(deviceCreate)) body: z.infer<typeof deviceCreate>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.devices.create(body, actorOf(engineer, request)));
  }

  @Patch(":id")
  @Requires("manage-devices")
  async update(
    @Param("id", idPipe) deviceId: string,
    @Body(new ZodPipe(devicePatch)) body: z.infer<typeof devicePatch>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    requirePolicies(engineer, body.consentOverride !== undefined);
    return ok(await this.devices.update(deviceId, body, actorOf(engineer, request)));
  }

  /** Привязать ПК к карточке оборудования в деске (null — отвязать). Право — как у правки ПК. */
  @Put(":id/cmdb")
  @Requires("manage-devices")
  async setCmdb(
    @Param("id", idPipe) deviceId: string,
    @Body(new ZodPipe(cmdbBody)) body: z.infer<typeof cmdbBody>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.cmdb.setForDevice(deviceId, body.cmdbItemId, actorOf(engineer, request)));
  }

  @Delete(":id")
  @Requires("manage-devices")
  async remove(@Param("id", idPipe) deviceId: string, @CurrentEngineer() engineer: Engineer, @Req() request: AuthedRequest) {
    return ok(await this.devices.remove(deviceId, actorOf(engineer, request)));
  }
}
